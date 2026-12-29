import { automation } from '@/lib/api';
import { AppError } from '@/lib/errors';
import { ingest, pollInbox } from '@/lib/email/inbound';
import { processOutbox } from '@/lib/email/outbox';
import { slaReminders } from '@/lib/jobs';

/** Called by n8n. Each job is safe to call at any time and any number of times. */
export const POST = automation(async (req, { job }) => {
  switch (job) {
    case 'outbox': return processOutbox();
    case 'inbox': return pollInbox();
    case 'sla': return slaReminders();
    case 'inbound': { // one complete raw email (RFC 822) in the body, for a mailbox that n8n reads itself
      const raw = Buffer.from(await req.arrayBuffer());
      if (raw.length < 20 || raw.length > 40 * 1048576) throw new AppError('Send one raw email in the request body.');
      return ingest(raw);
    }
    default: throw new AppError('Not found', 404);
  }
});
