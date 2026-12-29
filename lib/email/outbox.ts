import { asSystem, config, exclusive } from '../db';
import { env } from '../env';
import { load } from '../storage';
import { setStatus } from '../endorsements';
import { notifyStaff } from '../notify';
import { sendMail, SendError } from './transport';

const LOGIN_PAUSE_MIN = 15; // repeated wrong logins can get the server's address blocked by cPanel

/** Sends everything that is due. Only one process does this at a time, and each email is claimed before it is sent. */
export async function processOutbox(limit = 100) {
  if (!env.mail.live) return { sent: 0, failed: 0, retried: 0, note: 'MAIL_MODE is off. Emails stay in the queue.' };
  return (await exclusive('outbox', async () => {
    const out = { sent: 0, failed: 0, retried: 0, note: '' };
    // The process stopped while sending. It may have gone out, so a person decides.
    for (const m of await asSystem((tx) => tx.all(`SELECT id FROM email_messages WHERE status = 'sending' AND updated_at < now() - interval '10 minutes'`))) { await fail(m.id, 'Sending was interrupted. Check the Sent folder before you resend.'); out.failed++; }
    const paused = await asSystem((tx) => tx.one('SELECT 1 FROM mailbox_state WHERE mailbox = $1 AND send_paused_until > now()', [env.mail.address]));
    if (paused) return { ...out, note: 'Paused after a refused login.' };
    for (let i = 0; i < limit; i++) {
      const m = await asSystem((tx) => tx.one(`UPDATE email_messages SET status = 'sending', attempts = attempts + 1, updated_at = now()
        WHERE id = (SELECT id FROM email_messages WHERE status = 'queued' AND next_attempt_at <= now() ORDER BY (kind = 'notification'), created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`));
      if (!m) break;
      let response = '';
      try {
        const files = await asSystem((tx) => tx.all('SELECT * FROM email_attachments WHERE email_id = $1 ORDER BY file_name', [m.id]));
        const attachments = await Promise.all(files.map(async (f) => ({ filename: f.file_name, contentType: f.mime, content: await load(f.storage_key) })));
        response = await sendMail({ messageId: m.message_id, to: m.to_emails, cc: m.cc_emails, subject: m.subject, text: m.body_text, inReplyTo: m.in_reply_to, references: m.reference_ids, attachments, automatic: ['notification', 'account'].includes(m.kind) });
      } catch (e: any) {
        const kind = e instanceof SendError ? e.kind : 'fatal', max = (await asSystem(config)).max_email_attempts;
        if (kind === 'auth') {
          await asSystem(async (tx) => {
            await tx.run(`UPDATE email_messages SET status = 'queued', attempts = attempts - 1, last_error = $2, updated_at = now() WHERE id = $1`, [m.id, e.message]);
            await tx.run(`INSERT INTO mailbox_state (mailbox, last_send_error, send_paused_until) VALUES ($1,$2, now() + make_interval(mins => $3)) ON CONFLICT (mailbox) DO UPDATE SET last_send_error = excluded.last_send_error, send_paused_until = excluded.send_paused_until`, [env.mail.address, e.message, LOGIN_PAUSE_MIN]);
            await notifyStaff(tx, null, 'email_failed', { title: 'The mailbox login was refused. No emails are being sent.', link: '/admin/integrations', dedupe: `auth:${new Date().toISOString().slice(0, 10)}`, email: false });
          });
          out.note = e.message; break;
        }
        if (kind === 'retry' && m.attempts < max) {
          await asSystem((tx) => tx.run(`UPDATE email_messages SET status = 'queued', last_error = $2, next_attempt_at = now() + make_interval(mins => $3), updated_at = now() WHERE id = $1`, [m.id, e.message, Math.min(60, 2 ** (m.attempts - 1))]));
          await asSystem((tx) => tx.run(`INSERT INTO mailbox_state (mailbox, last_send_error) VALUES ($1,$2) ON CONFLICT (mailbox) DO UPDATE SET last_send_error = excluded.last_send_error`, [env.mail.address, e.message]));
          out.retried++;
        } else { await fail(m.id, kind === 'unsure' ? `${e.message}. The email may have been delivered: check the Sent folder before you resend.` : e.message); out.failed++; }
        continue;
      }
      // Outside the block above: once the server has accepted the email, a database problem must never cause a second sending
      await delivered(m, response); out.sent++;
    }
    return out;
  })) ?? { sent: 0, failed: 0, retried: 0, note: 'Another process is already sending.' };
}

async function delivered(m: any, response: string) {
  await asSystem(async (tx) => {
    await tx.run(`UPDATE email_messages SET status = 'sent', occurred_at = now(), provider_response = $2, last_error = '', updated_at = now() WHERE id = $1`, [m.id, response]);
    await tx.run(`INSERT INTO mailbox_state (mailbox, last_sent_at) VALUES ($1, now()) ON CONFLICT (mailbox) DO UPDATE SET last_sent_at = now(), last_send_error = '', send_paused_until = NULL`, [env.mail.address]);
    if (m.kind === 'account') await tx.run(`UPDATE email_messages SET body_text = '[Removed after sending: it held a password link]', clean_text = '' WHERE id = $1`, [m.id]);
    if (['notification', 'account'].includes(m.kind)) return;
    const list = await tx.all('SELECT e.id, e.ref, e.status, e.assigned_to FROM endorsements e JOIN email_message_endorsements l ON l.endorsement_id = e.id WHERE l.email_id = $1 ORDER BY e.ref', [m.id]);
    for (const e of list) {
      if (e.status === 'submitted') await setStatus(tx, e.id, 'sent', { source: 'system', emailId: m.id, note: 'Request emailed to the insurance company' });
      if (m.kind === 'follow_up') {
        await tx.run(`UPDATE endorsement_documents SET forwarded_at = now() WHERE endorsement_id = $1 AND forwarded_at IS NULL AND sha256 IN (SELECT sha256 FROM email_attachments WHERE email_id = $2)`, [e.id, m.id]);
        if (e.status === 'info_submitted') await setStatus(tx, e.id, 'under_process', { source: 'system', emailId: m.id, note: 'Your information was sent to the insurance company' });
      }
    }
    if (list.length) await notifyStaff(tx, list[0].assigned_to, 'email_sent', { title: `Email sent to ${m.to_emails[0]}: ${list.length > 1 ? `${list.length} endorsements` : list[0].ref}`, link: `/endorsements/${list[0].id}`, endorsementId: list[0].id });
  });
}
/** Marks an email as failed for good. The endorsement itself is never changed or lost. */
export async function fail(id: string, why: string, status: 'failed' | 'bounced' = 'failed') {
  await asSystem(async (tx) => {
    const m = (await tx.one('UPDATE email_messages SET status = $2, last_error = $3, updated_at = now() WHERE id = $1 RETURNING *', [id, status, why]))!;
    if (['notification', 'account'].includes(m.kind)) return; // no alert about an alert, which could loop
    const list = await tx.all(`UPDATE endorsements SET attention = $2 WHERE id IN (SELECT endorsement_id FROM email_message_endorsements WHERE email_id = $1) RETURNING id, ref, assigned_to`, [id, status === 'bounced' ? 'The email to the insurer was returned as undeliverable' : 'The email to the insurer failed']);
    await notifyStaff(tx, list[0]?.assigned_to ?? null, 'email_failed', { title: `Email ${status} for ${list.length > 1 ? `${list.length} endorsements` : list[0]?.ref ?? 'a request'}`, body: why, link: list[0] ? `/endorsements/${list[0].id}` : '/desk/emails', endorsementId: list[0]?.id });
  });
}
