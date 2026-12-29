import { z } from 'zod';
import { route, sendSoon } from '@/lib/api';
import { dismissReview, resolveReview } from '@/lib/email/inbound';
import { STATUSES } from '@/lib/status';

const body = z.union([z.object({ dismiss: z.literal(true) }), z.object({ endorsementIds: z.array(z.uuid()).min(1, 'Choose the endorsement').max(500), status: z.enum(STATUSES).nullable(), infoKind: z.enum(['information', 'documents', 'clarification']).optional(), visible: z.boolean(), note: z.string().trim().max(2000).optional() })]);
export const POST = route(['employee', 'super_admin'], async ({ req, actor, params }) => { const b = body.parse(await req.json()); if ('dismiss' in b) await dismissReview(actor, params.id); else await resolveReview(actor, params.id, b); sendSoon(); });
