import { z } from 'zod';
import { readForm, route, sendSoon } from '@/lib/api';
import { assign, clientReply, followUp, sendRequest, staffComment, staffStatus, staffUpload } from '@/lib/endorsements';
import { AppError } from '@/lib/errors';
import { STATUSES } from '@/lib/status';

const s = z.string().max(6000).default('');
/** Each service function checks the role and the record itself; see lib/endorsements.ts. */
export const POST = route([], async ({ req, actor, params: { id, action } }) => {
  switch (action) {
    case 'reply': { const f = await readForm(req); await clientReply(actor, id, s.parse(f.data.message), f.files); break; }
    case 'documents': { const f = await readForm(req); await staffUpload(actor, id, String(f.data.category), f.data.clientVisible === true, f.files); break; }
    case 'status': { const b = z.object({ status: z.enum(STATUSES), note: s, infoKind: z.enum(['information', 'documents', 'clarification']).optional() }).parse(await req.json()); await staffStatus(actor, id, b.status, b.note, b.infoKind); break; }
    case 'assign': { const b = z.object({ userId: z.uuid().nullable() }).parse(await req.json()); await assign(actor, [id], b.userId); break; }
    case 'comment': { const b = z.object({ body: s, visibility: z.enum(['internal', 'client']) }).parse(await req.json()); await staffComment(actor, id, b.body, b.visibility); break; }
    case 'follow-up': { const b = z.object({ message: s, documentIds: z.array(z.uuid()).max(20).default([]) }).parse(await req.json()); await followUp(actor, id, b.message, b.documentIds); break; }
    case 'send': await sendRequest(actor, id); break;
    default: throw new AppError('Not found', 404);
  }
  sendSoon();
});
