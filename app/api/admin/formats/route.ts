import { download, readForm, route } from '@/lib/api';
import { AppError } from '@/lib/errors';
import { analyseFormat, sampleFormat, saveFormat } from '@/lib/formats';

/** A form with `data` { action, insurerId, typeIds, id?, fields? } and the format file as `sheet`. */
export const POST = route(['super_admin'], async ({ req, actor }) => {
  const { data, sheet } = await readForm(req);
  switch (data.action) {
    case 'analyse': return analyseFormat(actor, data, sheet);
    case 'sample': { const f = await sampleFormat(actor, data, sheet); return download(f.data, f.name, 'application/octet-stream'); }
    case 'save': return saveFormat(actor, data, sheet);
    default: throw new AppError('Not found', 404);
  }
});
