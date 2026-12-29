import { randomUUID } from 'node:crypto';
import { env } from '../env';
import type { Tx } from '../db';
import type { StoredFile } from '../storage';

export type Outgoing = {
  kind: 'request' | 'batch_request' | 'follow_up' | 'notification' | 'account'; key: string; to: string[]; cc?: string[]; subject: string; body: string;
  orgId?: string; insurerId?: string; batchId?: string | null; endorsementIds?: string[]; files?: StoredFile[]; inReplyTo?: string; references?: string[]; clientVisible?: boolean; by?: string | null;
};
/** Puts an email in the send queue. The same key is never queued twice. Returns null when it already existed. */
export async function queueEmail(tx: Tx, m: Outgoing): Promise<string | null> {
  const id = randomUUID(), oneLine = m.subject.replace(/\s+/g, ' ').trim().slice(0, 300);
  const row = await tx.one<{ id: string }>(`INSERT INTO email_messages (id, direction, kind, org_id, insurer_id, batch_id, message_id, idempotency_key, in_reply_to, reference_ids, from_email, to_emails, cc_emails, subject, body_text, clean_text, status, client_visible, created_by)
    VALUES ($1,'out',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14,'queued',$15,$16) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
  [id, m.kind, m.orgId ?? null, m.insurerId ?? null, m.batchId ?? null, `<${id}@${env.mail.address.split('@')[1]}>`, m.key, m.inReplyTo ?? '', m.references ?? [], env.mail.address,
    m.to, m.cc ?? [], oneLine, m.body, m.clientVisible ?? false, m.by ?? null]);
  if (!row) return null;
  for (const e of m.endorsementIds ?? []) await tx.run('INSERT INTO email_message_endorsements VALUES ($1,$2)', [id, e]);
  for (const f of m.files ?? []) await tx.run('INSERT INTO email_attachments (email_id, file_name, mime, size, sha256, storage_key) VALUES ($1,$2,$3,$4,$5,$6)', [id, f.fileName, f.mime, f.size, f.sha256, f.storageKey]);
  return id;
}
