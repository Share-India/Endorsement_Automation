import type { Tx } from '../db';
import type { StoredFile } from '../storage';
import { AppError } from '../errors';
import { fmtDate } from '../format';
import { showValue, type Field } from '../fields';
import { makeWorkbook } from '../excel';
import { store } from '../storage';
import { queueEmail } from './queue';
import { completed, filledFrom, keepForm, type Format } from '../formats';

export const PLACEHOLDERS = ['reference', 'client_name', 'insurer_name', 'policy_number', 'policy_type', 'insured_name', 'endorsement_type', 'effective_date', 'description', 'remarks', 'details'];
export const DEFAULT_SUBJECT = 'Endorsement Request | {{client_name}} | Policy No. {{policy_number}} | Ref: {{reference}}';
export const DEFAULT_TEMPLATE = `Dear {{insurer_name}} Endorsement Team,

Kindly process the following endorsement request.

{{details}}

Supporting documents are attached where applicable. Please share the endorsement copy once this is done, or let us know if anything else is needed.

Please keep our reference number in the subject of your reply.

Regards,
Share India Insurance Brokers
{{our_email}}`;
export const fill = (t: string, v: Record<string, string>) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => v[k] ?? '');

type Full = Record<string, any> & { fields: Field[]; details: Record<string, string> };
const FULL = `SELECT e.*, o.name org_name, p.policy_number, p.policy_type, i.name insurer_name, i.endorsement_email, i.active insurer_active, i.subject_format, i.email_template, i.bulk_mode,
  t.name type_name, t.code type_code, coalesce(ft.questions, bt.columns, t.fields) fields, b.ref batch_ref, to_jsonb(ft) format
  FROM endorsements e JOIN organisations o ON o.id = e.org_id JOIN policies p ON p.id = e.policy_id JOIN insurance_companies i ON i.id = e.insurer_id JOIN endorsement_types t ON t.id = e.type_id
  LEFT JOIN endorsement_batches b ON b.id = e.batch_id LEFT JOIN bulk_upload_templates bt ON bt.id = b.template_id LEFT JOIN insurer_formats ft ON ft.id = e.format_id`;
export const loadFull = (tx: Tx, id: string) => tx.one<Full>(`${FULL} WHERE e.id = $1`, [id]);

const lines = (e: Full) => [
  ['Reference', e.ref], ['Client', e.org_name], ['Insured Name', e.insured_name], ['Policy Number', e.policy_number], ['Policy Type', e.policy_type], ['Endorsement Type', e.type_name],
  ['Effective Date', fmtDate(e.effective_date)], ...(e.format ? [['Completed Form', 'Attached, in your format']] : [['Change Required', e.description], ...e.fields.filter((f) => e.details[f.key]).map((f) => [f.label, showValue(f, e.details[f.key])]), ...(e.remarks ? [['Remarks', e.remarks]] : [])]),
].map(([k, v]) => `${k}: ${v}`).join('\n');
const values = (e: Full, over: Record<string, string> = {}) => ({
  reference: e.ref, client_name: e.org_name, insurer_name: e.insurer_name, policy_number: e.policy_number, policy_type: e.policy_type, insured_name: e.insured_name, endorsement_type: e.type_name,
  effective_date: fmtDate(e.effective_date), description: e.description, remarks: e.remarks, details: lines(e), our_email: process.env.MAIL_ADDRESS || 'service.ins@shareindia.co.in', ...over,
});
const recipients = async (tx: Tx, e: Full) => ({ to: [e.endorsement_email as string], cc: (await tx.all<{ email: string }>(`SELECT email FROM insurance_company_contacts WHERE insurer_id = $1 AND kind = 'cc'`, [e.insurer_id])).map((r) => r.email) });
const asFiles = (rows: any[]): StoredFile[] => rows.map((r) => ({ fileName: r.file_name, mime: r.mime, size: r.size, sha256: r.sha256, storageKey: r.storage_key }));

/** Why a request cannot be emailed to this insurer yet. */
const blocker = (e: Full) => !e.insurer_active ? 'The insurance company is inactive.' : !e.endorsement_email ? 'No endorsement email address is set for this insurance company.' : '';

/** Makes the completed insurer form of one request if it uses one and has none yet. Returns the file when it was made now. */
export async function ensureForm(tx: Tx, id: string) {
  const e = (await loadFull(tx, id))!;
  if (!e.format || (await tx.one(`SELECT 1 FROM endorsement_documents WHERE endorsement_id = $1 AND category = 'insurer_form'`, [id]))) return null;
  return keepForm(tx, e, await completed(e.format as Format, e.ref, [filledFrom(e)]), null);
}
/** Queues the first email for one endorsement. Safe to call again: it is queued once. */
export async function queueRequest(tx: Tx, id: string, by: string | null) {
  const e = (await loadFull(tx, id))!, why = blocker(e);
  if (why) { await tx.run('UPDATE endorsements SET attention = $2 WHERE id = $1', [id, `Not sent: ${why}`]); return why; }
  await ensureForm(tx, id);
  const files = asFiles(await tx.all(`SELECT * FROM endorsement_documents WHERE ((endorsement_id = $1 AND category IN ('insurer_form', 'client_submitted')) OR (batch_id = $2 AND endorsement_id IS NULL AND category = 'client_submitted')) ORDER BY category <> 'insurer_form', created_at`, [id, e.batch_id]));
  await queueEmail(tx, { kind: 'request', key: `request:${id}`, ...(await recipients(tx, e)), subject: fill(e.subject_format, values(e)), body: fill(e.email_template, values(e)),
    orgId: e.org_id, insurerId: e.insurer_id, batchId: e.batch_id, endorsementIds: [id], files, clientVisible: true, by });
  await tx.run(`UPDATE endorsements SET attention = '' WHERE id = $1`, [id]);
  return '';
}

/** Queues one email for a whole batch, with an Excel list of the valid records. */
export async function queueBatchRequest(tx: Tx, batchId: string, by: string | null) {
  const all = await tx.all<Full>(`${FULL} WHERE e.batch_id = $1 ORDER BY e.batch_row`, [batchId]), e = all[0], why = blocker(e);
  if (why) { await tx.run('UPDATE endorsements SET attention = $2 WHERE batch_id = $1', [batchId, `Not sent: ${why}`]); return why; }
  const files = asFiles(await tx.all(`SELECT * FROM endorsement_documents WHERE batch_id = $1 AND endorsement_id IS NULL AND category = 'client_submitted' ORDER BY created_at`, [batchId]));
  const ours = async () => store(`${e.batch_ref}.xlsx`, await makeWorkbook([{ name: 'Endorsements', columns: ['Reference', 'Insured Name', 'Effective Date', 'Change Required', ...e.fields.map((f) => f.label), 'Remarks'],
    rows: all.map((x) => [x.ref, x.insured_name, fmtDate(x.effective_date), x.description, ...e.fields.map((f) => x.details[f.key] ? showValue(f, x.details[f.key]) : ''), x.remarks]) }]));
  files.unshift(e.format ? await keepForm(tx, e, await completed(e.format as Format, e.batch_ref, all.map(filledFrom)), batchId) : await ours());
  const list = [`Batch Reference: ${e.batch_ref}`, `Client: ${e.org_name}`, `Policy Number: ${e.policy_number}`, `Policy Type: ${e.policy_type}`, `Endorsement Type: ${e.type_name}`, `Number of Records: ${all.length}`, '',
    'References:', ...all.map((x) => `${x.ref}: ${x.description.split('\n')[0]}, effective ${fmtDate(x.effective_date)}`), '', 'Full details are in the attached file. When replying about particular records, please mention their reference numbers.'].join('\n');
  const v = values(e, { reference: e.batch_ref, details: list, description: `${all.length} records`, remarks: '' });
  await queueEmail(tx, { kind: 'batch_request', key: `batch:${batchId}`, ...(await recipients(tx, e)), subject: fill(e.subject_format, v), body: fill(e.email_template, v),
    orgId: e.org_id, insurerId: e.insurer_id, batchId, endorsementIds: all.map((x) => x.id), files, clientVisible: true, by });
  await tx.run(`UPDATE endorsements SET attention = '' WHERE batch_id = $1`, [batchId]);
  return '';
}

/** Sends a further message, with chosen documents, in the same conversation as the original request. */
export async function queueFollowUp(tx: Tx, id: string, message: string, documentIds: string[], by: string) {
  const e = (await loadFull(tx, id))!, why = blocker(e);
  if (why) throw new AppError(why);
  const docs = documentIds.length ? await tx.all('SELECT * FROM endorsement_documents WHERE id = ANY($1::uuid[]) AND endorsement_id = $2', [documentIds, id]) : [];
  if (docs.length !== documentIds.length) throw new AppError('A chosen document does not belong to this endorsement.');
  const thread = await tx.all<{ message_id: string; subject: string }>(`SELECT m.message_id, m.subject FROM email_messages m JOIN email_message_endorsements l ON l.email_id = m.id
    WHERE l.endorsement_id = $1 AND m.kind IN ('request','batch_request','follow_up','inbound') AND m.status IN ('sent','received') ORDER BY m.created_at`, [id]);
  // Every follow-up names this endorsement, also when the first email covered a whole batch
  const base = `Endorsement Request | ${e.org_name} | Policy No. ${e.policy_number} | Ref: ${e.ref}`;
  const first = thread[0]?.subject.includes(e.ref) ? thread[0].subject.replace(/^(re:\s*)+/i, '') : base;
  return queueEmail(tx, { kind: 'follow_up', key: `follow:${crypto.randomUUID()}`, ...(await recipients(tx, e)), subject: `Re: ${first}`,
    body: `Dear ${e.insurer_name} Endorsement Team,\n\n${message}\n\nReference: ${e.ref}\nPolicy Number: ${e.policy_number}\nEndorsement Type: ${e.type_name}\n\nRegards,\nShare India Insurance Brokers`,
    orgId: e.org_id, insurerId: e.insurer_id, endorsementIds: [id], files: asFiles(docs), inReplyTo: thread.at(-1)?.message_id, references: thread.map((t) => t.message_id).slice(-15), clientVisible: true, by });
}
