import { route, sendSoon } from '@/lib/api';
import { isResource, save } from '@/lib/admin';
import { sendPasswordLink } from '@/lib/auth';
import { withCtx } from '@/lib/db';
import { AppError, notFound } from '@/lib/errors';

export const PUT = route(['super_admin'], async ({ req, actor, params }) => { if (!isResource(params.resource)) throw new AppError('Not found', 404); return save(actor, params.resource, await req.json(), params.id); });
/** Sends a new password link to a client or employee. */
export const POST = route(['super_admin'], async ({ actor, params }) => {
  if (!['clients', 'employees'].includes(params.resource)) throw new AppError('Not found', 404);
  if (!(await withCtx(actor, (tx) => tx.one('SELECT 1 FROM users WHERE id = $1 AND active', [params.id])))) throw notFound('An active login');
  const link = await sendPasswordLink(params.id, 'invite'); sendSoon(); return { link };
});
