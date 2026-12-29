import { route } from '@/lib/api';
import { withCtx } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { documentsOf, getEndorsement, timeline } from '@/lib/queries';

export const GET = route([], ({ actor, params }) => withCtx(actor, async (tx) => {
  const e = await getEndorsement(tx, params.id); if (!e) throw notFound('The endorsement');
  const staff = actor.role !== 'client', { attention, ...rest } = e;
  return { endorsement: staff ? e : rest, documents: await documentsOf(tx, e.id, e.batch_id), timeline: await timeline(tx, e.id, staff) };
}));
