import { readForm, route, sendSoon } from '@/lib/api';
import { withCtx } from '@/lib/db';
import { createEndorsement } from '@/lib/endorsements';
import { listEndorsements } from '@/lib/queries';

export const GET = route([], ({ req, actor }) => withCtx(actor, (tx) => listEndorsements(tx, Object.fromEntries(req.nextUrl.searchParams))).then((r) => (actor.role === 'client' ? { ...r, rows: r.rows.map(({ attention, ...x }) => x) } : r)));
export const POST = route(['client'], async ({ req, actor }) => { const f = await readForm(req), e = await createEndorsement(actor, f.data, f.files); sendSoon(); return { id: e.id, ref: e.ref }; });
