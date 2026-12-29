import { simpleParser, type AddressObject, type ParsedMail } from 'mailparser';
import { asSystem, config, exclusive, withCtx, type Actor, type Tx } from '../db';
import { env } from '../env';
import { AppError, notFound } from '../errors';
import { sha256 } from '../password';
import { cleanName, discard, fileProblem, store, type StoredFile } from '../storage';
import { mayAutoMove, STATUS_LABEL, type Status } from '../status';
import { nextVersion, setStatus } from '../endorsements';
import { notifyClient, notifyStaff } from '../notify';
import { askGemini } from './ai';
import { classify, freshText, type Verdict } from './classify';
import { fail } from './outbox';
import { findRefs, matchEmail } from './match';
import { withImap } from './transport';

export type Outcome = 'applied' | 'review' | 'recorded' | 'ignored' | 'duplicate' | 'bounce' | 'error';
type Attachment = { file: StoredFile; blocked: boolean };
const addresses = (a?: AddressObject | AddressObject[]) => (a ? [a].flat().flatMap((x) => x.value).map((v) => v.address?.toLowerCase()).filter((x): x is string => !!x) : []);
const log = (tx: Tx, messageId: string, outcome: Outcome, detail: object, emailId?: string) => tx.run('INSERT INTO email_processing_logs (message_id, email_id, outcome, detail) VALUES ($1,$2,$3,$4)', [messageId, emailId ?? null, outcome, detail]);
const headerText = (m: ParsedMail, k: string) => { const v = m.headers.get(k); return typeof v === 'string' ? v : Array.isArray(v) ? String(v[0]) : v ? JSON.stringify(v) : ''; };

/**
 * Reads one raw email and updates at most one endorsement.
 * Safe to call again with the same email: the message ID is unique in the database, so a repeat changes nothing.
 */
export async function ingest(raw: Buffer): Promise<{ outcome: Outcome; reason: string }> {
  const m = await simpleParser(raw), from = addresses(m.from)[0] ?? '', id = m.messageId?.match(/<[^<>\s]+>/)?.[0] ?? `<${sha256(raw)}@no-message-id>`;
  const seen = await asSystem(async (tx) => (await tx.one('SELECT 1 FROM email_messages WHERE message_id = $1', [id])) ?? tx.one(`SELECT 1 FROM email_processing_logs WHERE message_id = $1 AND outcome IN ('ignored','bounce')`, [id]));
  if (seen) { await asSystem((tx) => log(tx, id, 'duplicate', { from })); return { outcome: 'duplicate', reason: 'This email was already processed' }; }
  const done = async (outcome: Outcome, reason: string) => { await asSystem((tx) => log(tx, id, outcome, { from, reason })); return { outcome, reason }; };
  if (from === env.mail.address) return done('ignored', 'Sent by this mailbox');

  if (/^(mailer-daemon|postmaster)@/.test(from) || /report-type="?delivery-status/i.test(headerText(m, 'content-type'))) {
    const ids = raw.toString('latin1').match(/<[0-9a-f-]{36}@[^<>\s]+>/g) ?? [];
    const lost = await asSystem((tx) => tx.one(`SELECT id FROM email_messages WHERE message_id = ANY($1) AND direction = 'out'`, [ids]));
    if (!lost) return done('ignored', 'Delivery report for an email that is not from this portal');
    if (/^action:\s*(delayed|delivered|relayed)/im.test(raw.toString('latin1'))) return done('ignored', 'Delivery is delayed or confirmed, not failed');
    await fail(lost.id, `Returned by the mail server: ${(m.text ?? '').replace(/\s+/g, ' ').slice(0, 400)}`, 'bounced');
    return done('bounce', 'An email of this portal was returned');
  }

  const full = m.text ?? '', fresh = freshText(full), subject = (m.subject ?? '').replace(/\s+/g, ' ').slice(0, 300);
  const threadIds = [...new Set([m.inReplyTo, ...[m.references ?? []].flat().reverse()].flatMap((x) => x?.match(/<[^<>\s]+>/g) ?? []))];
  const { match, cfg } = await asSystem(async (tx) => ({ match: await matchEmail(tx, { from, subject, fresh, full, threadIds }), cfg: await config(tx) }));
  // The mailbox also gets other post. Only the message ID of unrelated emails is kept, never their content.
  if (!match.insurerId && !match.candidates.length && !findRefs(`${subject}\n${full}`).length && !/endorse?ment/i.test(`${subject}\n${fresh}`)) return done('ignored', 'Not about an endorsement');

  const auto = headerText(m, 'auto-submitted'), away = /\b(out of (the )?office|automatic reply|auto-?reply|on leave|away from)\b/i.test(`${subject}\n${fresh.slice(0, 300)}`) && !!(auto || /automatic reply|auto-?reply|out of office/i.test(subject));
  const forged = /\b(dmarc|spf)=fail\b/i.test(headerText(m, 'authentication-results'));
  const sure = match.ids.length === 1 && match.confidence >= cfg.match_threshold && !forged;
  let verdict: Verdict = classify(fresh);
  if (!away && sure && !verdict.status && cfg.ai_enabled && fresh.length > 10) verdict = (await askGemini(subject, fresh)) ?? verdict;

  const stored: Attachment[] = [], files: StoredFile[] = [];
  try {
    const rawFile = await store('original.eml', raw); files.push(rawFile);
    for (const a of m.attachments) {
      const name = cleanName(a.filename || 'attachment');
      if (a.related || (a.contentDisposition === 'inline' && a.contentType.startsWith('image/'))) continue; // signature logos
      if (fileProblem(name, a.content)) { stored.push({ blocked: true, file: { fileName: name, mime: a.contentType, size: a.size, sha256: sha256(a.content), storageKey: '' } }); continue; }
      const f = await store(name, a.content); files.push(f); stored.push({ blocked: false, file: f });
    }
    const result = await asSystem(async (tx) => {
      const row = await tx.one<{ id: string }>(`INSERT INTO email_messages (direction, kind, insurer_id, message_id, in_reply_to, reference_ids, from_email, to_emails, cc_emails, subject, body_text, clean_text, raw_key, status, occurred_at)
        VALUES ('in','inbound',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'received',$12) ON CONFLICT (message_id) DO NOTHING RETURNING id`,
      [match.insurerId, id, threadIds[0] ?? '', threadIds, from, addresses(m.to), addresses(m.cc), subject, full.slice(0, 200_000), fresh.slice(0, 20_000), rawFile.storageKey, m.date && +m.date < Date.now() ? m.date : new Date()]);
      if (!row) return null;
      for (const { file: f, blocked } of stored) await tx.run('INSERT INTO email_attachments (email_id, file_name, mime, size, sha256, storage_key, blocked) VALUES ($1,$2,$3,$4,$5,$6,$7)', [row.id, f.fileName, f.mime, f.size, f.sha256, f.storageKey, blocked]);
      const finish = async (outcome: Outcome, reason: string) => { await log(tx, id, outcome, { from, reason, match: match.reason, matchConfidence: match.confidence, status: verdict.status, statusConfidence: verdict.confidence, source: verdict.source, refs: match.candidates.map((c) => c.ref) }, row.id); return { outcome, reason }; };
      const review = async (kind: 'unmatched' | 'confirm_status', reason: string) => {
        await tx.run('INSERT INTO unmatched_emails (email_id, kind, reason, candidates, suggested_status, suggested_info_kind, suggestion_source, confidence) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          [row.id, kind, reason, JSON.stringify(match.candidates), verdict.status, verdict.infoKind ?? null, verdict.status ? verdict.source : '', verdict.confidence]);
        const e = kind === 'confirm_status' ? await tx.one('SELECT assigned_to FROM endorsements WHERE id = $1', [match.ids[0]]) : null;
        await notifyStaff(tx, e?.assigned_to ?? null, 'unmatched', { title: kind === 'unmatched' ? `Email needs matching: ${subject || '(no subject)'}` : `Confirm the status of ${match.candidates.find((c) => c.id === match.ids[0])?.ref}`, body: `${reason}\nFrom: ${from}`, link: `/desk/review?id=${row.id}` });
        return finish('review', reason);
      };
      if (!sure) return review('unmatched', forged ? 'The sender could not be verified (SPF or DMARC failed)' : match.reason);
      const target = match.ids[0], e = (await tx.one('SELECT status FROM endorsements WHERE id = $1 FOR UPDATE', [target]))!;
      await attach(tx, row.id, [target]);
      if (away) return finish('recorded', 'Out-of-office reply');
      if (!verdict.status || verdict.conflict) return review('confirm_status', verdict.reason);
      const to = verdict.status, final = ['approved', 'completed', 'rejected'].includes(to), step = mayAutoMove(e.status, to);
      if (step === 'review') return review('confirm_status', `The endorsement is already ${STATUS_LABEL[e.status as Status]}, but this email reads as ${STATUS_LABEL[to]}`);
      if (verdict.source === 'ai' && final) return review('confirm_status', `AI reads this as ${STATUS_LABEL[to]}. A person must confirm it. ${verdict.reason}`);
      if (verdict.source === 'ai' && verdict.confidence < cfg.ai_threshold) return review('confirm_status', `AI is not sure (${Math.round(verdict.confidence * 100)}%). ${verdict.reason}`);
      if (!cfg.auto_apply_statuses.includes(to)) return review('confirm_status', `${STATUS_LABEL[to]} must be confirmed by a person`);
      await apply(tx, { emailId: row.id, ids: [target], status: step === 'move' ? to : null, docsFinal: to === 'completed', infoKind: verdict.infoKind, by: null, visible: true });
      return finish(step === 'move' ? 'applied' : 'recorded', step === 'move' ? `Status set to ${STATUS_LABEL[to]}` : 'Added to the history; the status did not need to change');
    });
    if (result) return result;
    await discard(files); return done('duplicate', 'This email was already processed');
  } catch (e) { await discard(files); throw e; }
}

/** Links an email to endorsements of one client. */
async function attach(tx: Tx, emailId: string, ids: string[]) {
  const orgs = await tx.all('SELECT DISTINCT org_id FROM endorsements WHERE id = ANY($1::uuid[])', [ids]);
  if (orgs.length !== 1) throw new AppError('One email can only be linked to endorsements of the same client.');
  for (const e of ids) await tx.run('INSERT INTO email_message_endorsements VALUES ($1,$2) ON CONFLICT DO NOTHING', [emailId, e]);
  await tx.run('UPDATE email_messages SET org_id = $2, insurer_id = (SELECT insurer_id FROM endorsements WHERE id = $3), updated_at = now() WHERE id = $1', [emailId, orgs[0].org_id, ids[0]]);
}
type Apply = { emailId: string; ids: string[]; status: Status | null; docsFinal: boolean; infoKind?: string; by: string | null; visible: boolean; note?: string };
async function apply(tx: Tx, a: Apply) {
  const m = (await tx.one('SELECT clean_text, body_text FROM email_messages WHERE id = $1', [a.emailId]))!, text = (m.clean_text || m.body_text).slice(0, 4000);
  const files = await tx.all('SELECT * FROM email_attachments WHERE email_id = $1 AND NOT blocked', [a.emailId]);
  await tx.run('UPDATE email_messages SET client_visible = $2 WHERE id = $1', [a.emailId, a.visible]);
  for (const id of a.ids) {
    const e = (await tx.one('UPDATE endorsements SET first_response_at = coalesce(first_response_at, now()), updated_at = now() WHERE id = $1 RETURNING *', [id]))!;
    for (const f of files) {
      if (await tx.one('SELECT 1 FROM endorsement_documents WHERE endorsement_id = $1 AND source_email_id = $2 AND sha256 = $3', [id, a.emailId, f.sha256])) continue;
      const final = a.docsFinal && /\.(pdf|docx?|jpe?g|png|zip)$/i.test(f.file_name);
      await tx.run('INSERT INTO endorsement_documents (org_id, endorsement_id, category, file_name, mime, size, sha256, storage_key, source_email_id, client_visible, version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [e.org_id, id, final ? 'final_copy' : 'insurer_communication', f.file_name, f.mime, f.size, f.sha256, f.storage_key, a.emailId, final || a.visible, await nextVersion(tx, id, f.file_name)]);
    }
    if (a.status) await setStatus(tx, id, a.status, { source: 'insurer_email', emailId: a.emailId, by: a.by, infoKind: a.infoKind, note: a.note ?? '', insurerResponse: a.visible ? text : a.note, noEmail: a.ids.length > 1 });
    else if (a.visible && !['completed', 'rejected'].includes(e.status)) await tx.run('UPDATE endorsements SET insurer_response = $2 WHERE id = $1', [id, text]);
    if (!a.by) await notifyStaff(tx, e.assigned_to, 'response', { title: `Insurer replied on ${e.ref}${a.status ? `: ${STATUS_LABEL[a.status]}` : ''}`, body: text.slice(0, 1500), link: `/endorsements/${id}`, endorsementId: id });
  }
  if (a.status && a.ids.length > 1) { // one summary email instead of one per endorsement
    const list = await tx.all('SELECT ref, org_id, batch_id FROM endorsements WHERE id = ANY($1::uuid[]) ORDER BY ref', [a.ids]), batch = list.every((e) => e.batch_id === list[0].batch_id) && list[0].batch_id;
    await notifyClient(tx, list[0].org_id, a.status === 'completed' || a.status === 'rejected' || a.status === 'info_required' ? a.status : 'response', { title: `${list.length} endorsements are now: ${STATUS_LABEL[a.status]}`, body: `${list.map((e) => e.ref).join('\n')}${a.visible ? `\n\nMessage from the insurance company:\n${text.slice(0, 1500)}` : ''}`, link: batch ? `/batches/${batch}` : '/endorsements' });
  }
}

type Decision = { endorsementIds: string[]; status: Status | null; infoKind?: string; visible: boolean; note?: string };
/** A person links the email and confirms what it means. This is the only way an email can touch several endorsements. */
export async function resolveReview(a: Actor, emailId: string, d: Decision) {
  await openReview(a, emailId, async (tx) => {
    for (const id of d.endorsementIds) if (!(await tx.one('SELECT 1 FROM endorsements WHERE id = $1', [id]))) throw notFound('The endorsement');
  }, async (tx) => {
    await tx.run('DELETE FROM email_message_endorsements WHERE email_id = $1', [emailId]);
    await attach(tx, emailId, d.endorsementIds);
    await apply(tx, { emailId, ids: d.endorsementIds, status: d.status, docsFinal: d.status === 'completed', infoKind: d.infoKind, by: a.userId, visible: d.visible, note: d.note });
  }, 'resolved');
}
export const dismissReview = (a: Actor, emailId: string) => openReview(a, emailId, async () => {}, async () => {}, 'dismissed');
async function openReview(a: Actor, emailId: string, check: (tx: Tx) => Promise<void>, act: (tx: Tx) => Promise<void>, state: string) {
  if (a.role === 'client') throw new AppError('You do not have permission for this.', 403);
  await withCtx(a, async (tx) => {
    const r = await tx.one('SELECT id FROM unmatched_emails WHERE email_id = $1', [emailId]);
    if (!r) throw notFound('The email');
    await check(tx); await tx.elevate();
    if (!(await tx.run(`UPDATE unmatched_emails SET state = $2, resolved_by = $3, resolved_at = now() WHERE id = $1 AND state = 'open'`, [r.id, state, a.userId]))) throw new AppError('A colleague already handled this email.', 409);
    await act(tx);
  });
}

/** Reads new emails from the inbox. The mailbox is opened read-only: nothing is marked, moved or deleted. */
export async function pollInbox() {
  const counts: Partial<Record<Outcome, number>> = {};
  if (!env.mail.live) return { counts, note: 'MAIL_MODE is off. The inbox is not read.' };
  const box = env.mail.address, set = (q: string, a: unknown[]) => asSystem((tx) => tx.run(`UPDATE mailbox_state SET ${q} WHERE mailbox = $1`, [box, ...a]));
  const ran = await exclusive('inbox', async () => {
    let st = (await asSystem(async (tx) => { await tx.run('INSERT INTO mailbox_state (mailbox) VALUES ($1) ON CONFLICT DO NOTHING', [box]); return tx.one('SELECT * FROM mailbox_state WHERE mailbox = $1', [box]); }))!;
    try {
      await withImap(async (c) => {
        const b = await c.mailboxOpen('INBOX', { readOnly: true }), validity = String(b.uidValidity);
        if (st.uid_validity !== validity) {
          // First connection, or the server renumbered the mailbox. After a renumbering, message IDs stop double processing.
          const days = st.uid_validity ? 14 : env.mail.backfillDays, old = days ? await c.search({ since: new Date(Date.now() - days * 864e5) }, { uid: true }) : [];
          const last = old && old.length ? Math.min(...old) - 1 : b.uidNext - 1;
          await set('uid_validity = $2, last_uid = $3, fail_uid = 0, fail_count = 0', [validity, last]); st = { ...st, last_uid: last, fail_uid: 0, fail_count: 0 };
        }
        if (!b.exists || b.uidNext - 1 <= st.last_uid) return;
        const uids = ((await c.search({ uid: `${st.last_uid + 1}:*` }, { uid: true })) || []).filter((u) => u > st.last_uid).sort((x, y) => x - y);
        for (const uid of uids) {
          try {
            const msg = await c.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
            if (msg && msg.source) { const r = await ingest(msg.source); counts[r.outcome] = (counts[r.outcome] ?? 0) + 1; }
          } catch (e: any) {
            // Try the same email three times, then step over it so the ones behind it are still read
            const n = st.fail_uid === uid ? st.fail_count + 1 : 1;
            await set('fail_uid = $2, fail_count = $3', [uid, n]);
            await asSystem((tx) => log(tx, `uid:${validity}:${uid}`, 'error', { error: String(e.message).slice(0, 500), attempt: n }));
            counts.error = (counts.error ?? 0) + 1;
            if (n < 3) throw e;
            await asSystem((tx) => notifyStaff(tx, null, 'unmatched', { title: 'An incoming email could not be read. Open it in webmail.', body: String(e.message), link: '/admin/integrations', dedupe: `uid:${validity}:${uid}` }));
          }
          await set('last_uid = $2', [uid]);
        }
      });
      await set(`last_read_at = now(), last_read_error = ''`, []);
      return '';
    } catch (e: any) { await set('last_read_error = $2', [String(e.message).slice(0, 500)]); return String(e.message); }
  });
  return { counts, note: ran === null ? 'Another process is already reading the inbox.' : ran };
}
