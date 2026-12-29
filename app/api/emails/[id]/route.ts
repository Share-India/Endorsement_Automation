import { z } from 'zod';
import { route, sendSoon } from '@/lib/api';
import { withCtx } from '@/lib/db';
import { resendEmail } from '@/lib/endorsements';
import { notFound } from '@/lib/errors';

export const POST = route(['employee', 'super_admin'], async ({ req, actor, params }) => {
  const b = z.discriminatedUnion('action', [z.object({ action: z.literal('resend') }), z.object({ action: z.literal('visibility'), visible: z.boolean() })]).parse(await req.json());
  if (b.action === 'resend') { await resendEmail(actor, params.id); sendSoon(); return; }
  await withCtx(actor, async (tx) => {
    if (!(await tx.one(`SELECT 1 FROM email_messages WHERE id = $1 AND direction = 'in'`, [params.id]))) throw notFound('The email');
    await tx.elevate();
    await tx.run('UPDATE email_messages SET client_visible = $2 WHERE id = $1', [params.id, b.visible]);
    await tx.run(`UPDATE endorsement_documents SET client_visible = $2 WHERE source_email_id = $1 AND category <> 'final_copy'`, [params.id, b.visible]);
    await tx.run(`INSERT INTO audit_logs (actor_id, actor_role, action, entity, entity_id, changes) VALUES ($1,$2,'visibility','email_messages',$3,$4)`, [actor.userId, actor.role, params.id, { client_visible: b.visible }]);
  });
});
