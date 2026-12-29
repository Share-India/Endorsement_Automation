import { download, route } from '@/lib/api';
import { withCtx } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { load } from '@/lib/storage';

export const GET = route(['employee', 'super_admin'], async ({ actor, params }) => {
  const d = await withCtx(actor, (tx) => tx.one('SELECT * FROM email_attachments WHERE id = $1 AND NOT blocked', [params.id])); if (!d) throw notFound('The attachment');
  return download(await load(d.storage_key), d.file_name, d.mime);
});
