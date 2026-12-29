import { download, route } from '@/lib/api';
import { withCtx } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { removeFormat } from '@/lib/formats';
import { load } from '@/lib/storage';

/** The original file. */
export const GET = route(['super_admin'], async ({ actor, params }) => { const f = await withCtx(actor, (tx) => tx.one('SELECT file_name, mime, storage_key FROM insurer_formats WHERE id = $1', [params.id])); if (!f) throw notFound('The format'); return download(await load(f.storage_key), f.file_name, f.mime); });
export const DELETE = route(['super_admin'], ({ actor, params }) => removeFormat(actor, params.id));
