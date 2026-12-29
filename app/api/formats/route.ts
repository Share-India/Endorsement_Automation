import { download, route } from '@/lib/api';
import { tryOut } from '@/lib/formats';

/** The insurer's file with the client's answers so far. Nothing is saved or sent. */
export const POST = route(['client'], async ({ req, actor }) => { const f = await tryOut(actor, await req.json()); return download(f.data, f.name, 'application/octet-stream'); });
