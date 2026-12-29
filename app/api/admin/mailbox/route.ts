import { route } from '@/lib/api';
import { asSystem } from '@/lib/db';
import { checkMailbox } from '@/lib/email/check';
import { pollInbox } from '@/lib/email/inbound';
import { processOutbox } from '@/lib/email/outbox';
import { env } from '@/lib/env';
import { AppError } from '@/lib/errors';

export const POST = route(['super_admin'], async ({ req }) => {
  if (!env.mail.live) throw new AppError('MAIL_MODE is off on the server.');
  if ((await req.json()).action === 'test') { const lines = await checkMailbox(); if (lines[0]?.ok) await asSystem((tx) => tx.run('UPDATE mailbox_state SET send_paused_until = NULL WHERE mailbox = $1', [env.mail.address])); return { lines }; }
  const o = await processOutbox(), i = await pollInbox();
  return { lines: [{ ok: !o.note && !o.failed, text: `Sent ${o.sent}, failed ${o.failed}, to retry ${o.retried}. ${o.note}` }, { ok: !i.note, text: `Read ${Object.values(i.counts).reduce((a, b) => a + (b ?? 0), 0)} new emails. ${i.note}` }] };
});
