import { download, readForm, route, sendSoon, XLSX } from '@/lib/api';
import { bulkFile, errorReport, previewBulk, submitBulk } from '@/lib/bulk';
import { AppError } from '@/lib/errors';

/** GET /api/bulk/<endorsement type id>?format=<format id> downloads the file to fill in. */
export const GET = route([], async ({ req, actor, params }) => { const f = await bulkFile(actor, params.action, req.nextUrl.searchParams.get('format')); return download(f.data, f.name, XLSX); });
export const POST = route(['client'], async ({ req, actor, params }) => {
  const f = await readForm(req);
  if (!f.sheet) throw new AppError('Choose the completed Excel file.');
  if (!/\.xlsx?$/i.test(f.sheet.name) || f.sheet.data.length > 5 * 1048576) throw new AppError('Upload the completed list as an Excel file (.xlsx or .xls) of at most 5 MB.');
  switch (params.action) {
    case 'preview': return previewBulk(actor, f.data, f.sheet);
    case 'errors': return download(await errorReport(actor, f.data, f.sheet), 'error-report.xlsx', XLSX);
    case 'submit': { const b = await submitBulk(actor, f.data, f.sheet, f.files); sendSoon(); return b; }
    default: throw new AppError('Not found', 404);
  }
});
