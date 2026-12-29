import { z } from 'zod';
import { config, withCtx, type Actor, type Tx } from './db';
import { AppError, notFound } from './errors';
import { checkFields, identityKey, type Field } from './fields';
import { fmtDate } from './format';
import { INFO_LABEL, isClosed, STATUS_LABEL, type Status } from './status';
import { notifyClient, notifyStaff, type ClientEvent } from './notify';
import { queueEmail } from './email/queue';
import { withStored, type Upload } from './storage';
import { ensureForm, queueFollowUp, queueRequest, queueBatchRequest } from './email/requests';
import { activeFormat, changed } from './formats';
import { isOwn } from './format-fields';

const text = (max: number, label: string) => z.string().trim().min(1, `${label} is missing`).max(max, `${label} is too long`);
export const policyChoice = z.union([
  z.object({ policyId: z.uuid() }),
  z.object({ insurerId: z.uuid('Choose the insurance company'), policyNumber: text(60, 'Policy number'), policyType: text(80, 'Policy type'), insuredName: text(160, 'Insured name') }),
]);
export const newEndorsement = z.object({
  policy: policyChoice, typeId: z.uuid('Choose the endorsement type'), insuredName: text(160, 'Insured name'), description: text(3000, 'Description of the change'),
  effectiveDate: z.iso.date('Choose the effective date'), remarks: z.string().trim().max(2000).default(''), details: z.record(z.string(), z.unknown()).default({}), idempotencyKey: z.uuid(),
});
/** The answers for an insurance company's own format. Everything else comes from the policy. */
const formatEndorsement = newEndorsement.pick({ policy: true, typeId: true, details: true, idempotencyKey: true }).extend({ formatId: z.uuid() });
/** What a request is about in one line, for lists: "Addition of Member: E-201, Asha". */
export const summary = (type: string, fields: Field[], v: Record<string, string>) => { const what = fields.filter((f) => f.identity).map((f) => v[f.key]).filter(Boolean).join(', '); return `${type}${what ? `: ${what}` : ''}`; };
type PolicyRow = { id: string; org_id: string; insurer_id: string; policy_type: string; insured_name: string; policy_number: string };

export function needClient(a: Actor): asserts a is Actor & { orgId: string } { if (a.role !== 'client' || !a.orgId) throw new AppError('Only client logins can submit endorsements.', 403); }
export const isStaff = (a: Actor) => a.role !== 'client';
const needStaff = (a: Actor) => { if (!isStaff(a)) throw new AppError('You do not have permission for this.', 403); };

/** Finds the chosen policy, or adds the one the client typed in (marked as not verified). Runs with the client's own rights. */
export async function resolvePolicy(tx: Tx, a: Actor & { orgId: string }, p: z.infer<typeof policyChoice>): Promise<PolicyRow> {
  if ('policyId' in p) {
    const r = await tx.one<PolicyRow>('SELECT * FROM policies WHERE id = $1 AND active', [p.policyId]);
    if (!r) throw notFound('The policy');
    return r;
  }
  const find = () => tx.one<PolicyRow>('SELECT * FROM policies WHERE insurer_id = $1 AND upper(policy_number) = upper($2)', [p.insurerId, p.policyNumber]);
  const old = await find();
  if (old) return old;
  if (!(await tx.one('SELECT 1 FROM insurer_directory WHERE id = $1 AND active', [p.insurerId]))) throw notFound('The insurance company');
  await tx.run('INSERT INTO policies (org_id, insurer_id, policy_number, policy_type, insured_name, verified) VALUES ($1,$2,$3,$4,$5,false) ON CONFLICT DO NOTHING', [a.orgId, p.insurerId, p.policyNumber, p.policyType, p.insuredName]);
  return (await find())!;
}
/** The type, if it may be used for this policy and insurer. */
export async function resolveType(tx: Tx, typeId: string, policy: PolicyRow) {
  const t = await tx.one<{ id: string; name: string; code: string; fields: Field[]; policy_types: string[]; bulk_enabled: boolean; sla_hours: number | null }>('SELECT * FROM endorsement_types WHERE id = $1 AND active', [typeId]);
  if (!t) throw notFound('The endorsement type');
  if (t.policy_types.length && !t.policy_types.includes(policy.policy_type)) throw new AppError(`${t.name} is not available for ${policy.policy_type} policies.`);
  const only = await tx.all<{ type_id: string }>('SELECT type_id FROM insurance_company_types WHERE insurer_id = $1', [policy.insurer_id]);
  if (only.length && !only.some((x) => x.type_id === t.id)) throw new AppError(`This insurance company does not accept ${t.name} requests through the portal. Contact Share India.`);
  return t;
}
/** An open request for the same member, vehicle or address on the same policy. */
export async function openDuplicate(tx: Tx, policyId: string, typeId: string, fields: Field[], values: Record<string, string>) {
  const key = identityKey(fields, values);
  if (!key.replace(/\|/g, '')) return undefined;
  const rows = await tx.all<{ ref: string; details: Record<string, string> }>(`SELECT ref, details FROM endorsements WHERE policy_id = $1 AND type_id = $2 AND status NOT IN ('completed','rejected')`, [policyId, typeId]);
  return rows.find((r) => identityKey(fields, r.details) === key)?.ref;
}
export const submissionDefaults = async (tx: Tx, orgId: string, typeId: string, insurerId: string) => (await tx.one<{ due: Date; rm: string | null }>('SELECT due, rm FROM submission_defaults($1,$2,$3)', [orgId, typeId, insurerId]))!;

export async function createEndorsement(a: Actor, raw: unknown, uploads: Upload[]) {
  needClient(a);
  const own = (raw as any)?.formatId ? formatEndorsement.parse(raw) : null, d = own ? { ...own, insuredName: '', description: '', effectiveDate: '', remarks: '' } : newEndorsement.parse(raw);
  return withStored(uploads, (files) => withCtx(a, async (tx) => {
    const again = await tx.one<{ id: string; ref: string }>('SELECT id, ref FROM endorsements WHERE idempotency_key = $1', [d.idempotencyKey]);
    if (again) throw Object.assign(new AppError('already-submitted', 200), { again });
    const policy = await resolvePolicy(tx, a, d.policy), type = await resolveType(tx, d.typeId, policy);
    const format = await activeFormat(tx, policy.insurer_id, type.id);
    if (format?.id !== own?.formatId) throw changed();
    const fields = format?.questions ?? type.fields, { values, errors } = checkFields(fields, d.details);
    if (Object.keys(errors).length) throw new AppError('Correct the highlighted fields.', 422, errors);
    const details = Object.fromEntries(Object.entries(values).filter(([k]) => !isOwn(k)));
    if (format) Object.assign(d, { insuredName: policy.insured_name, description: summary(type.name, fields, values), effectiveDate: values._effective, remarks: values._remarks ?? '' });
    const dup = await openDuplicate(tx, policy.id, type.id, fields, details);
    if (dup) throw new AppError(`The same request is already open as ${dup}. Track it there, or contact Share India to change it.`, 409);
    const auto = await submissionDefaults(tx, a.orgId, type.id, policy.insurer_id);
    const e = (await tx.one<{ id: string; ref: string }>(`INSERT INTO endorsements (ref, org_id, policy_id, insurer_id, type_id, insured_name, description, effective_date, remarks, details, submitted_by, sla_due_at, idempotency_key, assigned_to, format_id)
      VALUES (next_reference('END'),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id, ref`,
    [a.orgId, policy.id, policy.insurer_id, type.id, d.insuredName, d.description, d.effectiveDate, d.remarks, details, a.userId, auto.due, d.idempotencyKey, auto.rm, format?.id ?? null]))!;
    for (const f of files) await tx.run(`INSERT INTO endorsement_documents (org_id, endorsement_id, category, file_name, mime, size, sha256, storage_key, uploaded_by) VALUES ($1,$2,'client_submitted',$3,$4,$5,$6,$7,$8)`, [a.orgId, e.id, f.fileName, f.mime, f.size, f.sha256, f.storageKey, a.userId]);
    await tx.elevate();
    if (format) { const s = await ensureForm(tx, e.id); if (s) files.push(s); } // in the list, so it is removed again if anything below fails
    await tx.run(`INSERT INTO endorsement_status_history (endorsement_id, to_status, source, note, changed_by) VALUES ($1,'submitted','client','Request submitted through the portal',$2)`, [e.id, a.userId]);
    const link = `/endorsements/${e.id}`, org = (await tx.one('SELECT name FROM organisations WHERE id = $1', [a.orgId]))!;
    await notifyClient(tx, a.orgId, 'submitted', { title: `${e.ref} submitted: ${type.name}`, body: `Your request "${type.name}" on policy ${policy.policy_number} was received.\nReference: ${e.ref}`, link, endorsementId: e.id });
    await notifyStaff(tx, auto.rm, 'new', { title: `New endorsement ${e.ref} from ${org.name}`, body: `${type.name} on policy ${policy.policy_number}, effective ${fmtDate(d.effectiveDate)}.`, link, endorsementId: e.id });
    if ((await config(tx)).auto_send) await queueRequest(tx, e.id, null);
    return e;
  })).catch((e) => { if (e?.again) return e.again as { id: string; ref: string }; throw e; });
}
type Change = { source: 'client' | 'system' | 'insurer_email' | 'staff'; note?: string; by?: string | null; emailId?: string; infoKind?: string | null; insurerResponse?: string; noEmail?: boolean };
/** The only place where a status changes. Writes history, keeps the time limit fair, and tells the client. Needs an elevated transaction. */
export async function setStatus(tx: Tx, id: string, to: Status, c: Change) {
  const e = await tx.one('SELECT * FROM endorsements WHERE id = $1 FOR UPDATE', [id]);
  if (!e) throw notFound('The endorsement');
  const from = e.status as Status, closing = isClosed(to), waited = from === 'info_required' && to !== 'info_required';
  await tx.run(`UPDATE endorsements SET status = $2, status_changed_at = CASE WHEN status = $2 THEN status_changed_at ELSE now() END, info_kind = $3, insurer_response = coalesce($4, insurer_response),
      closed_at = CASE WHEN $5 THEN coalesce(closed_at, now()) END, sent_at = CASE WHEN $2 = 'sent' THEN coalesce(sent_at, now()) ELSE sent_at END,
      sla_due_at = CASE WHEN $6 THEN sla_due_at + (now() - status_changed_at) ELSE sla_due_at END, updated_at = now() WHERE id = $1`,
  [id, to, to === 'info_required' ? c.infoKind || 'information' : null, c.insurerResponse ?? null, closing, waited]);
  await tx.run('INSERT INTO endorsement_status_history (endorsement_id, from_status, to_status, source, note, email_id, changed_by) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, from, to, c.source, c.note ?? '', c.emailId ?? null, c.by ?? null]);
  const link = `/endorsements/${id}`, quote = c.insurerResponse ? `\n\nMessage from the insurance company:\n${c.insurerResponse.slice(0, 1500)}` : c.note ? `\n\n${c.note}` : '';
  const EVENT: Partial<Record<Status, [ClientEvent, string, string]>> = {
    sent: ['sent', `${e.ref} sent to the insurance company`, `Your request ${e.ref} was sent to the insurance company.`],
    info_required: ['info_required', `Action needed on ${e.ref}: ${INFO_LABEL[c.infoKind || 'information'].toLowerCase()}`, `The insurance company needs something more for ${e.ref}. Open the request to reply or upload documents.${quote}`],
    completed: ['completed', `${e.ref} completed`, `Your request ${e.ref} is complete. The endorsement copy, when provided by the insurer, is on the request page.${quote}`],
    rejected: ['rejected', `${e.ref} rejected by the insurance company`, `The insurance company did not accept ${e.ref}.${quote}`],
  };
  const other: [ClientEvent, string, string] = ['response', `${e.ref} is now: ${STATUS_LABEL[to]}`, `The status of ${e.ref} changed to ${STATUS_LABEL[to]}.${quote}`];
  // In a bulk upload, "sent" would mean one email per record, so it shows in the portal only
  if (to !== 'submitted' && c.source !== 'client') { const [ev, title, body] = EVENT[to] ?? other; await notifyClient(tx, e.org_id, ev, { title, body, link, endorsementId: id, email: !c.noEmail && !(to === 'sent' && e.batch_id) }); }
}

/** Checks access with the person's own rights, then continues with system rights. */
export async function onEndorsement<T>(a: Actor, id: string, fn: (tx: Tx, e: Record<string, any>) => Promise<T>) {
  return withCtx(a, async (tx) => {
    const e = await tx.one('SELECT * FROM endorsements WHERE id = $1', [id]);
    if (!e) throw notFound('The endorsement');
    await tx.elevate();
    return fn(tx, e);
  });
}
/** The next version number when a file with the same name is uploaded again. */
export const nextVersion = async (tx: Tx, id: string, name: string) => (await tx.one<{ v: number }>('SELECT coalesce(max(version), 0) + 1 v FROM endorsement_documents WHERE endorsement_id = $1 AND lower(file_name) = lower($2)', [id, name]))!.v;

/** A client's answer to a question from the insurer, or extra documents at any other time. */
export async function clientReply(a: Actor, id: string, message: string, uploads: Upload[]) {
  needClient(a);
  message = message.trim().slice(0, 4000);
  if (!message && !uploads.length) throw new AppError('Write a message or attach a document.');
  return withStored(uploads, (files) => onEndorsement(a, id, async (tx, e) => {
    if (isClosed(e.status)) throw new AppError('This endorsement is closed. Raise a new endorsement for further changes.', 409);
    if (message) await tx.run(`INSERT INTO endorsement_comments (endorsement_id, author_id, visibility, body) VALUES ($1,$2,'client',$3)`, [id, a.userId, message]);
    for (const f of files) await tx.run(`INSERT INTO endorsement_documents (org_id, endorsement_id, category, file_name, mime, size, sha256, storage_key, uploaded_by, version) VALUES ($1,$2,'additional_information',$3,$4,$5,$6,$7,$8,$9)`,
      [e.org_id, id, f.fileName, f.mime, f.size, f.sha256, f.storageKey, a.userId, await nextVersion(tx, id, f.fileName)]);
    if (e.status === 'info_required') await setStatus(tx, id, 'info_submitted', { source: 'client', by: a.userId, note: 'The client replied to the insurer’s request' });
    else await tx.run('UPDATE endorsements SET updated_at = now() WHERE id = $1', [id]);
    await notifyStaff(tx, e.assigned_to, 'client_reply', { title: `Client replied on ${e.ref}`, body: `${message || 'No message.'}\n\nDocuments added: ${files.length}. Check them and send them to the insurer.`, link: `/endorsements/${id}`, endorsementId: id });
  }));
}

export async function staffStatus(a: Actor, id: string, to: Status, note: string, infoKind?: string) {
  needStaff(a);
  if (['info_required', 'rejected'].includes(to) && !note.trim()) throw new AppError('Write a note for the client that explains this status.');
  await onEndorsement(a, id, async (tx, e) => {
    if (e.status === to && to !== 'info_required') throw new AppError(`The status is already ${STATUS_LABEL[to]}.`);
    await setStatus(tx, id, to, { source: 'staff', by: a.userId, note: note.trim(), infoKind });
  });
}
export async function assign(a: Actor, ids: string[], userId: string | null) {
  needStaff(a);
  for (const id of ids) await onEndorsement(a, id, async (tx, e) => {
    if (userId && !(await tx.one(`SELECT 1 FROM users WHERE id = $1 AND active AND role <> 'client'`, [userId]))) throw notFound('The employee');
    await tx.run('UPDATE endorsements SET assigned_to = $2, updated_at = now() WHERE id = $1', [id, userId]);
    if (userId && userId !== a.userId) await notifyStaff(tx, userId, 'new', { title: `${e.ref} was assigned to you`, link: `/endorsements/${id}`, endorsementId: id });
  });
}
export async function staffComment(a: Actor, id: string, body: string, visibility: 'internal' | 'client') {
  needStaff(a);
  if (!body.trim()) throw new AppError('Write a comment first.');
  await onEndorsement(a, id, async (tx, e) => {
    await tx.run('INSERT INTO endorsement_comments (endorsement_id, author_id, visibility, body) VALUES ($1,$2,$3,$4)', [id, a.userId, visibility, body.trim().slice(0, 4000)]);
    if (visibility === 'client') await notifyClient(tx, e.org_id, 'response', { title: `New message on ${e.ref}`, body: body.trim().slice(0, 1500), link: `/endorsements/${id}`, endorsementId: id });
  });
}
/** Staff can add a document, for example a final copy that arrived by another route. */
export async function staffUpload(a: Actor, id: string, category: string, clientVisible: boolean, uploads: Upload[]) {
  needStaff(a);
  if (!uploads.length) throw new AppError('Choose a file first.');
  if (!['client_submitted', 'insurer_communication', 'additional_information', 'final_copy'].includes(category)) throw new AppError('Choose a document category.');
  await withStored(uploads, (files) => onEndorsement(a, id, async (tx, e) => {
    for (const f of files) await tx.run('INSERT INTO endorsement_documents (org_id, endorsement_id, category, file_name, mime, size, sha256, storage_key, uploaded_by, client_visible, version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [e.org_id, id, category, f.fileName, f.mime, f.size, f.sha256, f.storageKey, a.userId, clientVisible || category === 'final_copy', await nextVersion(tx, id, f.fileName)]);
  }));
}
export async function followUp(a: Actor, id: string, message: string, documentIds: string[]) {
  needStaff(a);
  if (!message.trim()) throw new AppError('Write a message to the insurer.');
  await onEndorsement(a, id, async (tx, e) => {
    if (e.status === 'submitted') throw new AppError('The first request was not sent yet. Send that first.');
    await queueFollowUp(tx, id, message.trim().slice(0, 6000), documentIds, a.userId);
  });
}
/** Sends the first request when it was held back or could not be queued. */
export async function sendRequest(a: Actor, id: string) {
  needStaff(a);
  await onEndorsement(a, id, async (tx, e) => {
    const old = await tx.one(`SELECT m.id, m.status FROM email_messages m JOIN email_message_endorsements l ON l.email_id = m.id WHERE l.endorsement_id = $1 AND m.kind IN ('request','batch_request') ORDER BY m.created_at DESC LIMIT 1`, [id]);
    if (old) throw new AppError(old.status === 'failed' || old.status === 'bounced' ? 'Use Resend on the failed email below.' : 'The request email is already queued or sent.', 409);
    const mode = e.batch_id && (await tx.one('SELECT bulk_mode FROM insurance_companies WHERE id = $1', [e.insurer_id]))!.bulk_mode;
    const why = mode === 'consolidated' ? await queueBatchRequest(tx, e.batch_id, a.userId) : await queueRequest(tx, id, a.userId);
    if (why) throw new AppError(why);
  });
}
/** Puts a failed email in the queue again (the same record), or sends a second copy of one that was already sent. */
export async function resendEmail(a: Actor, emailId: string) {
  needStaff(a);
  return withCtx(a, async (tx) => {
    const m = await tx.one(`SELECT * FROM email_messages WHERE id = $1 AND direction = 'out'`, [emailId]);
    if (!m) throw notFound('The email');
    if (m.kind === 'account') throw new AppError('Account emails cannot be resent. Reset the password again instead.');
    if (['queued', 'sending'].includes(m.status)) throw new AppError('This email is already waiting to be sent.', 409);
    await tx.elevate();
    // The insurer's address may have been corrected since the first attempt
    const fresh = m.insurer_id ? await tx.one('SELECT endorsement_email e, active FROM insurance_companies WHERE id = $1', [m.insurer_id]) : null;
    if (fresh && (!fresh.e || !fresh.active)) throw new AppError('This insurance company is inactive or has no email address.');
    if (m.status === 'sent') {
      const copy = await queueEmail(tx, { kind: m.kind, key: `resend:${crypto.randomUUID()}`, to: fresh ? [fresh.e] : m.to_emails, cc: m.cc_emails, subject: m.subject, body: m.body_text, orgId: m.org_id, insurerId: m.insurer_id, batchId: m.batch_id,
        inReplyTo: m.message_id, references: [...m.reference_ids, m.message_id], clientVisible: m.client_visible, by: a.userId, endorsementIds: (await tx.all('SELECT endorsement_id id FROM email_message_endorsements WHERE email_id = $1', [emailId])).map((r) => r.id) });
      await tx.run('INSERT INTO email_attachments (email_id, file_name, mime, size, sha256, storage_key) SELECT $2, file_name, mime, size, sha256, storage_key FROM email_attachments WHERE email_id = $1', [emailId, copy]);
    } else await tx.run(`UPDATE email_messages SET status = 'queued', attempts = 0, next_attempt_at = now(), last_error = '', to_emails = $2, updated_at = now() WHERE id = $1`, [emailId, fresh ? [fresh.e] : m.to_emails]);
    await tx.run(`UPDATE endorsements SET attention = '' WHERE id IN (SELECT endorsement_id FROM email_message_endorsements WHERE email_id = $1)`, [emailId]);
    await tx.run(`INSERT INTO audit_logs (actor_id, actor_role, action, entity, entity_id) VALUES ($1,$2,'resend','email_messages',$3)`, [a.userId, a.role, emailId]);
  });
}
