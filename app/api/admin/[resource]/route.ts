import { route, sendSoon } from '@/lib/api';
import { isResource, list, save } from '@/lib/admin';
import { withCtx } from '@/lib/db';
import { AppError } from '@/lib/errors';

const kind = (k: string) => { if (!isResource(k)) throw new AppError('Not found', 404); return k; };
export const GET = route(['super_admin'], ({ actor, params }) => withCtx(actor, (tx) => list(tx, kind(params.resource))));
export const POST = route(['super_admin'], async ({ req, actor, params }) => { const r = await save(actor, kind(params.resource), await req.json()); sendSoon(); return r; });
