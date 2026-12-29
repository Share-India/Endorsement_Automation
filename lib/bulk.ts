import ExcelJS from 'exceljs';
import { z } from 'zod';
import { config, withCtx, type Actor, type Tx } from './db';
import { AppError, notFound } from './errors';
import { checkField, checkFields, identityKey, type Field } from './fields';
import { fmtDate } from './format';
import { makeWorkbook, styleHeader } from './excel';
import { isOwn } from './format-fields';
import { plain, readExcel } from './format-files';
import { activeFormat, blankFile, changed, commonOf, ownFile, type Format } from './formats';
import { needClient, policyChoice, resolvePolicy, resolveType, submissionDefaults, summary } from './endorsements';
import { queueBatchRequest, queueRequest } from './email/requests';
import { notifyClient, notifyStaff } from './notify';
import { withStored, type Upload } from './storage';

export const MAX_ROWS = 500;
const BASE: Field[] = [
  { key: '_effective', label: 'Effective Date', type: 'date', required: true },
  { key: '_remarks', label: 'Remarks', type: 'text', required: false, max: 1000 },
];
/** Column order of every template: effective date, the fields of the type, remarks. */
const columnsOf = (fields: Field[]) => [BASE[0], ...fields, BASE[1]];
const heading = (f: Field) => f.label + (f.required ? ' *' : '');
const MARK = 'SI-TEMPLATE';
/** `cols` are all columns of the file in order, `columns` the fields that belong to the type or the insurer's format. */
type Template = { id: string; version: number; columns: Field[]; cols: Field[]; code: string; name: string };

export async function activeTemplate(tx: Tx, typeId: string) {
  const t = await tx.one<Omit<Template, 'cols'>>(`SELECT b.id, b.version, b.columns, t.code, t.name FROM bulk_upload_templates b JOIN endorsement_types t ON t.id = b.type_id WHERE t.id = $1 AND t.active AND t.bulk_enabled AND b.active`, [typeId]);
  if (!t) throw notFound('The bulk template');
  return { ...t, cols: columnsOf(t.columns) } as Template;
}
/** The same list with the questions of an insurance company's format instead of the portal's own. */
const forFormat = (t: Template, f: Format): Template => { const once = commonOf(f).map((q) => q.key); return { ...t, code: `FORMAT:${f.id}`, columns: f.questions.filter((q) => !isOwn(q.key)), cols: f.questions.filter((q) => !once.includes(q.key)) }; };
/** The file a client fills in for a bulk upload: the insurer's own list where it has one. */
export async function bulkFile(a: Actor, typeId: string, formatId: string | null) {
  const { t, f } = await withCtx(a, async (tx) => ({ t: await activeTemplate(tx, typeId), f: formatId ? await tx.one<Format>('SELECT * FROM insurer_formats WHERE id = $1 AND type_id = $2 AND active', [formatId, typeId]) : null }));
  if (formatId && !f) throw changed();
  if (f && ownFile(f)) return { name: f.file_name, data: await blankFile(f) };
  return { name: f ? f.file_name.replace(/\.\w+$/, '') + ' list.xlsx' : `${t.code}_template_v${t.version}.xlsx`, data: await buildTemplate(f ? forFormat(t, f) : t) };
}
export async function buildTemplate(t: Template): Promise<Buffer> {
  const wb = new ExcelJS.Workbook(), cols = t.cols;
  const ws = wb.addWorksheet('Endorsements', { views: [{ state: 'frozen', ySplit: 1 }] });
  styleHeader(ws.addRow(cols.map(heading)));
  const lists = wb.addWorksheet('Lists', { state: 'veryHidden' });
  cols.forEach((f, i) => {
    const col = ws.getColumn(i + 1); col.width = Math.max(18, f.label.length + 6);
    if (f.type === 'date') col.numFmt = 'dd-mm-yyyy'; else if (f.type !== 'number') col.numFmt = '@'; // text keeps leading zeros
    ws.getCell(1, i + 1).numFmt = '@';
    if (f.type === 'select') f.options!.forEach((o, r) => { lists.getCell(r + 1, i + 1).value = o; });
    const L = lists.getColumn(i + 1).letter;
    for (let r = 2; r <= MAX_ROWS + 1; r++) {
      const c = ws.getCell(r, i + 1), base = { allowBlank: !f.required, showErrorMessage: true, errorTitle: f.label };
      if (f.type === 'select') c.dataValidation = { ...base, type: 'list', formulae: [`Lists!$${L}$1:$${L}$${f.options!.length}`], error: 'Choose a value from the list.' };
      else if (f.type === 'date') c.dataValidation = { ...base, type: 'date', operator: 'greaterThan', formulae: [new Date(Date.UTC(1900, 0, 1))], error: 'Enter a date as DD-MM-YYYY.' };
      else if (f.type === 'number') c.dataValidation = { ...base, type: 'decimal', operator: 'greaterThanOrEqual', formulae: [f.min ?? 0], error: `Enter a number of ${f.min ?? 0} or more.` };
    }
  });
  const help = wb.addWorksheet('Instructions');
  help.columns = [{ width: 32 }, { width: 14 }, { width: 80 }];
  help.addRow([`${t.name}: bulk upload template`]).font = { bold: true, size: 14 };
  [['1. Enter one record per row on the "Endorsements" sheet, starting at row 2.'], ['2. Do not rename, move, add or delete columns.'], [`3. Use at most ${MAX_ROWS} rows. Columns marked * are required.`], ['4. Save as .xlsx and upload it in the portal.'], []].forEach((r) => help.addRow(r));
  styleHeader(help.addRow(['Column', 'Required', 'What to enter']));
  const HINT: Record<Field['type'], string> = { text: 'Text', textarea: 'Text', number: 'Number', date: 'Date as DD-MM-YYYY', select: '', email: 'Email address', phone: '10-digit mobile number' };
  cols.forEach((f) => help.addRow([f.label, f.required ? 'Yes' : 'No', [f.type === 'select' ? `One of: ${f.options!.join(', ')}` : HINT[f.type], f.help, f.past && 'Not in the future'].filter(Boolean).join('. ')]));
  const meta = wb.addWorksheet('Meta', { state: 'veryHidden' }); meta.addRow([MARK, t.code, t.version]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export type BulkRow = { row: number; values: Record<string, string>; errors: { column: string; message: string }[] };
export type Preview = { columns: { key: string; label: string }[]; rows: BulkRow[]; valid: number; invalid: number };

export async function readTemplate(t: Template, data: Buffer): Promise<BulkRow[]> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(data as any); } catch { throw new AppError('This file could not be read. Upload the .xlsx template downloaded from this page.'); }
  const meta = wb.getWorksheet('Meta')?.getRow(1), ws = wb.getWorksheet('Endorsements');
  if (!ws || meta?.getCell(1).value !== MARK) throw new AppError('This is not a Share India template. Download the template from this page, fill it in, and upload it.');
  if (meta.getCell(2).value !== t.code) throw new AppError(`This template is for a different endorsement type. Download the template for "${t.name}".`);
  if (Number(meta.getCell(3).value) !== t.version) throw new AppError('This template is an old version. Download the current template and copy your records into it.');
  const cols = t.cols;
  const seen = Array.from({ length: Math.max(cols.length, Math.min(ws.columnCount, 200)) }, (_, i) => String(plain(ws.getCell(1, i + 1).value) ?? '').trim());
  const wrong = seen.findIndex((h, i) => h !== (cols[i] ? heading(cols[i]) : ''));
  if (wrong >= 0) throw new AppError(`Column ${wrong + 1} should be "${cols[wrong] ? heading(cols[wrong]) : '(empty)'}" but is "${seen[wrong] || '(empty)'}". Do not change the template's columns.`);
  const raw: { row: number; values: Record<string, unknown> }[] = [];
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const values = Object.fromEntries(cols.map((f, i) => [f.key, plain(r.getCell(i + 1).value)]));
    if (Object.values(values).every((v) => v == null || String(v).trim() === '')) return;
    if (raw.length >= MAX_ROWS) throw new AppError(`The file has more than ${MAX_ROWS} records. Split it into smaller files.`);
    raw.push({ row: n, values });
  });
  return checkRows(t, cols, raw);
}
/** Applies the rules of every column, and finds records that appear twice. */
function checkRows(t: Template, cols: Field[], raw: { row: number; values: Record<string, unknown> }[]): BulkRow[] {
  const rows: BulkRow[] = [], first = new Map<string, number>();
  for (const { row: n, values: v } of raw) {
    const out: BulkRow = { row: n, values: {}, errors: [] };
    cols.forEach((f) => { const c = checkField(f, v[f.key]); out.values[f.key] = c.value; if (c.error) out.errors.push({ column: f.label, message: c.error }); });
    const key = identityKey(t.columns, out.values) || JSON.stringify(out.values);
    if (key.replace(/\|/g, '')) { if (first.has(key)) out.errors.push({ column: 'Record', message: `Duplicate of row ${first.get(key)}` }); else first.set(key, n); }
    rows.push(out);
  }
  if (!rows.length) throw new AppError('The file has no records. Enter one record per row under the column headings.');
  return rows;
}
const request = z.object({ policy: policyChoice, typeId: z.uuid('Choose the endorsement type'), formatId: z.uuid().optional(), common: z.record(z.string(), z.unknown()).default({}) });

async function examine(tx: Tx, a: Actor & { orgId: string }, d: z.infer<typeof request>, data: Buffer, save: boolean) {
  // A preview must not create a policy, so a policy typed in by the client is only looked up here
  let policy: Awaited<ReturnType<typeof resolvePolicy>> | undefined;
  if (save || 'policyId' in d.policy) policy = await resolvePolicy(tx, a, d.policy);
  else policy = await tx.one('SELECT * FROM policies WHERE insurer_id = $1 AND upper(policy_number) = upper($2)', [d.policy.insurerId, d.policy.policyNumber]) as any;
  const p = d.policy as any;
  const type = await resolveType(tx, d.typeId, policy ?? { id: '', org_id: a.orgId, insurer_id: p.insurerId, policy_type: p.policyType, insured_name: p.insuredName, policy_number: p.policyNumber });
  const format = await activeFormat(tx, policy?.insurer_id ?? p.insurerId, d.typeId);
  if (format?.id !== d.formatId) throw changed();
  const base = await activeTemplate(tx, d.typeId), t = format ? forFormat(base, format) : base;
  let rows: BulkRow[];
  if (format && ownFile(format)) { const at = t.cols as (Field & { at: string })[]; rows = checkRows(t, t.cols, (await readExcel(data, format.layout, at.map((q) => q.at), MAX_ROWS)).map((r) => ({ row: r.row, values: Object.fromEntries(at.map((q) => [q.key, r.values[q.at]])) }))); }
  else rows = await readTemplate(t, data);
  if (format) { // answers given once on the page count for every record
    const once = commonOf(format), { values, errors } = checkFields(once, d.common);
    if (Object.keys(errors).length) throw new AppError(Object.values(errors)[0], 422, errors);
    for (const r of rows) Object.assign(r.values, values);
  }
  if (policy) {
    const open = new Map((await tx.all<{ ref: string; details: Record<string, string> }>(`SELECT ref, details FROM endorsements WHERE policy_id = $1 AND type_id = $2 AND status NOT IN ('completed','rejected')`, [policy.id, d.typeId])).map((e) => [identityKey(t.columns, e.details), e.ref]));
    for (const r of rows) { const ref = open.get(identityKey(t.columns, r.values)); if (ref && identityKey(t.columns, r.values)) r.errors.push({ column: 'Record', message: `Already requested as ${ref}` }); }
  }
  return { policy, type, t, rows, format };
}
export async function previewBulk(a: Actor, raw: unknown, file: Upload): Promise<Preview> {
  needClient(a);
  const d = request.parse(raw);
  return withCtx(a, async (tx) => {
    const { t, rows } = await examine(tx, a, d, file.data, false);
    const valid = rows.filter((r) => !r.errors.length).length;
    return { columns: t.cols.map((f) => ({ key: f.key, label: f.label })), rows, valid, invalid: rows.length - valid };
  });
}
export async function errorReport(a: Actor, raw: unknown, file: Upload) {
  const p = await previewBulk(a, raw, file);
  return makeWorkbook([{ name: 'Errors', columns: ['Row in your file', 'Column', 'Problem', 'Value entered'], rows: p.rows.flatMap((r) => r.errors.map((e) => [r.row, e.column, e.message, r.values[p.columns.find((c) => c.label === e.column)?.key ?? ''] ?? ''])) },
    { name: 'Records with errors', columns: ['Row in your file', ...p.columns.map((c) => c.label), 'Problems'], rows: p.rows.filter((r) => r.errors.length).map((r) => [r.row, ...p.columns.map((c) => r.values[c.key]), r.errors.map((e) => e.message).join('; ')]) }]);
}

const submit = request.extend({ idempotencyKey: z.uuid(), skipInvalid: z.boolean().default(false) });
/** Creates the batch and one endorsement per valid row, all in one transaction. The file is checked again here. */
export async function submitBulk(a: Actor, raw: unknown, file: Upload, documents: Upload[]) {
  needClient(a);
  const d = submit.parse(raw);
  return withStored([file, ...documents], ([sheet, ...docs]) => withCtx(a, async (tx) => {
    const again = await tx.one('SELECT id, ref, valid_rows FROM endorsement_batches WHERE idempotency_key = $1', [d.idempotencyKey]);
    if (again) throw Object.assign(new AppError('already-submitted', 200), { again });
    const { policy: found, type, t, rows, format } = await examine(tx, a, d, file.data, true), policy = found!;
    const good = rows.filter((r) => !r.errors.length);
    if (!good.length) throw new AppError('No record in this file is valid. Correct the errors and upload it again.');
    if (good.length < rows.length && !d.skipInvalid) throw new AppError(`${rows.length - good.length} records have errors. Correct them, or choose to submit only the valid records.`);
    const auto = await submissionDefaults(tx, a.orgId, type.id, policy.insurer_id);
    const b = (await tx.one<{ id: string; ref: string }>(`INSERT INTO endorsement_batches (ref, org_id, policy_id, insurer_id, type_id, template_id, file_name, total_rows, valid_rows, idempotency_key, submitted_by)
      VALUES (next_reference('BAT'),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, ref`, [a.orgId, policy.id, policy.insurer_id, type.id, t.id, sheet.fileName, rows.length, good.length, d.idempotencyKey, a.userId]))!;
    for (const [f, cat] of [[sheet, 'bulk_upload'], ...docs.map((x) => [x, 'client_submitted'])] as [typeof sheet, string][])
      await tx.run('INSERT INTO endorsement_documents (org_id, batch_id, category, file_name, mime, size, sha256, storage_key, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [a.orgId, b.id, cat, f.fileName, f.mime, f.size, f.sha256, f.storageKey, a.userId]);
    const ids: string[] = [];
    for (const r of good) {
      const { _effective, _remarks, ...rest } = r.values, details = Object.fromEntries(Object.entries(rest).filter(([, v]) => v));
      ids.push((await tx.one<{ id: string }>(`INSERT INTO endorsements (ref, org_id, policy_id, insurer_id, type_id, batch_id, batch_row, insured_name, description, effective_date, remarks, details, submitted_by, sla_due_at, idempotency_key, assigned_to, format_id)
        VALUES (next_reference('END'),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [a.orgId, policy.id, policy.insurer_id, type.id, b.id, r.row, policy.insured_name, summary(type.name, t.columns, details), _effective, _remarks ?? '', details, a.userId, auto.due, `${d.idempotencyKey}:${r.row}`, auto.rm, format?.id ?? null]))!.id);
    }
    await tx.elevate();
    await tx.run(`INSERT INTO endorsement_status_history (endorsement_id, to_status, source, note, changed_by) SELECT unnest($1::uuid[]), 'submitted', 'client', $2, $3`, [ids, `Submitted in bulk upload ${b.ref}`, a.userId]);
    const org = (await tx.one('SELECT name FROM organisations WHERE id = $1', [a.orgId]))!, link = `/batches/${b.id}`;
    await notifyClient(tx, a.orgId, 'submitted', { title: `Bulk upload ${b.ref} submitted: ${good.length} records`, body: `${good.length} "${type.name}" requests on policy ${policy.policy_number} were received. Each has its own reference number.`, link });
    await notifyStaff(tx, auto.rm, 'new', { title: `New bulk upload ${b.ref} from ${org.name}: ${good.length} records`, body: `${type.name} on policy ${policy.policy_number}, received ${fmtDate(new Date())}.`, link });
    if ((await config(tx)).auto_send) {
      if ((await tx.one('SELECT bulk_mode FROM insurance_companies WHERE id = $1', [policy.insurer_id]))!.bulk_mode === 'consolidated') await queueBatchRequest(tx, b.id, null);
      else for (const id of ids) await queueRequest(tx, id, null);
    }
    return { ...b, valid_rows: good.length };
  })).catch((e) => { if (e?.again) return e.again as { id: string; ref: string; valid_rows: number }; throw e; });
}
