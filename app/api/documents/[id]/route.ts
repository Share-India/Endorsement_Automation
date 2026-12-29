import { download, route } from '@/lib/api';
import { withCtx } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { load } from '@/lib/storage';

/** Row-level security decides whether this person may see the document; otherwise it does not exist for them. */
export const GET = route([], async ({ req, actor, params }) => {
  const d = await withCtx(actor, async (tx) => {
    const r = await tx.one('SELECT * FROM endorsement_documents WHERE id = $1', [params.id]); if (!r) throw notFound('The document');
    await tx.run(`INSERT INTO audit_logs (actor_id, actor_role, action, entity, entity_id) VALUES ($1,$2,'download','endorsement_documents',$3)`, [actor.userId, actor.role, r.id]); return r;
  });
  return download(await load(d.storage_key), d.file_name, d.mime, req.nextUrl.searchParams.has('view') && /pdf|image\/(png|jpeg)/.test(d.mime));
});
