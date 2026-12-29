// Insurance companies' own formats: reading a new one, saving versions, and producing the completed file for a request.
import JSZip from 'jszip';
import { z } from 'zod';
import { withCtx, type Actor, type Tx } from './db';
import { AppError, notFound } from './errors';
import { field } from './field-schema';
import { checkField, type Field } from './fields';
import { actionOf, autoValue, EFFECTIVE, keyFrom, sheetFor, SOURCES, suggest, type ClientFormat, type FormatField, type Known, type Source } from './format-fields';
import { fillFile, findPlaces, isColumn, isPlace, kindOf, viewOf, type Kind, type Layout, type Row, type View } from './format-files';
import { fmtDate, todayIST } from './format';
import { cleanName, fileProblem, load, store, withStored, type StoredFile, type Upload } from './storage';

export type Format = { id: string; insurer_id: string; type_id: string; version: number; kind: Kind; file_name: string; storage_key: string; layout: Layout; fields: FormatField[]; questions: (Field & { at?: string })[]; view: View };
export const activeFormat = (tx: Tx, insurerId: string, typeId: string) => tx.one<Format>('SELECT * FROM insurer_formats WHERE insurer_id = $1 AND type_id = $2 AND active', [insurerId, typeId]);

/** The client can fill in the insurer's own Excel list and upload it. Other formats get a list made by the portal. */
export const ownFile = (f: Pick<Format, 'kind' | 'layout' | 'questions'>) => f.kind === 'xlsx' && !!f.layout.table && f.questions.some((q) => q.at && isColumn(q.at));
/** Questions asked once on the page for a whole bulk upload, because the uploaded file has no place for them. */
export const commonOf = (f: Pick<Format, 'kind' | 'layout' | 'questions'>) => f.questions.filter((q) => (ownFile(f) ? !q.at || q.at.endsWith('_') : !!f.layout.table && !!q.at && !isColumn(q.at)));
export const forClient = (f: Format): ClientFormat => ({ id: f.id, insurer_id: f.insurer_id, type_id: f.type_id, kind: f.kind, file_name: f.file_name, fields: f.fields, questions: f.questions, view: f.view, ownFile: ownFile(f), common: commonOf(f).map((q) => q.key) });

// Filling in ----------------------------------------------------------------------
export type Filled = { ref: string; details: Record<string, string>; effective: string; remarks: string; known: Known };
const today = () => fmtDate(todayIST());
const rowOf = (f: Format, x: Filled, i: number): Row => Object.fromEntries(f.fields.map((q) => [q.at, q.source ? { type: q.source === 'serial' || q.source === 'age' ? 'number' as const : 'text' as const, text: autoValue(q, f.fields, { ...x.known, serial: String(i + 1), reference: x.ref, today: today(), broker_name: 'Share India Insurance Brokers' }, { ...x.details, _effective: x.effective }) }
  : { type: q.type, text: q.key === '_effective' ? x.effective : q.key === '_remarks' ? x.remarks : x.details[q.key] ?? '' }]));
const produce = async (f: Format, rows: Filled[]) => fillFile(f.kind, await load(f.storage_key), f.layout, f.fields.map((q) => q.at), rows.map((r, i) => rowOf(f, r, i)));
export const blankFile = async (f: Format) => fillFile(f.kind, await load(f.storage_key), f.layout, [], []);
const named = (ref: string, f: Format) => cleanName(`${ref} ${f.file_name}`);
/** One completed file. A form for a single record is made once per record, and several are packed together. */
export async function completed(f: Format, ref: string, rows: Filled[]): Promise<Upload> {
  if (f.layout.table || rows.length === 1) return { name: named(ref, f), data: await produce(f, rows) };
  const zip = new JSZip(); for (const r of rows) zip.file(named(r.ref, f), await produce(f, [r]));
  return { name: `${ref}.zip`, data: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) };
}
export const filledFrom = (e: Record<string, any>): Filled => ({ ref: e.ref, details: e.details, effective: e.effective_date instanceof Date ? e.effective_date.toISOString().slice(0, 10) : String(e.effective_date).slice(0, 10), remarks: e.remarks,
  known: { policy_number: e.policy_number, policy_type: e.policy_type, insured_name: e.insured_name, client_name: e.org_name, insurer_name: e.insurer_name, endorsement_type: e.type_name } });
/** Saves a completed file with the request, or with the whole batch. Runs with system rights. */
export async function keepForm(tx: Tx, e: Record<string, any>, up: Upload, batchId: string | null): Promise<StoredFile> {
  const s = await store(up.name, up.data);
  await tx.run(`INSERT INTO endorsement_documents (org_id, endorsement_id, batch_id, category, file_name, mime, size, sha256, storage_key, uploaded_by) VALUES ($1,$2,$3,'insurer_form',$4,$5,$6,$7,$8,$9)`, [e.org_id, batchId ? null : e.id, batchId, s.fileName, s.mime, s.size, s.sha256, s.storageKey, e.submitted_by]);
  return s;
}
/** The filled-in file before submitting, so the client can check it. Unfinished answers stay empty. */
export async function tryOut(a: Actor, raw: unknown): Promise<Upload> {
  const d = z.object({ formatId: z.uuid(), details: z.record(z.string(), z.unknown()), known: z.object({ policy_number: z.string().max(60), policy_type: z.string().max(80), insured_name: z.string().max(160) }) }).parse(raw);
  return withCtx(a, async (tx) => {
    const f = await tx.one<Format & { insurer: string; type: string }>('SELECT f.*, i.name insurer, t.name type FROM insurer_formats f JOIN insurer_directory i ON i.id = f.insurer_id JOIN endorsement_types t ON t.id = f.type_id WHERE f.id = $1 AND f.active', [d.formatId]); if (!f) throw changed();
    const v = Object.fromEntries(f.questions.map((q) => { const c = checkField(q, d.details[q.key]); return [q.key, c.error ? '' : c.value]; })), org = await tx.one('SELECT name FROM organisations WHERE id = $1', [a.orgId]);
    return completed(f, 'Draft', [{ ref: 'Given after submission', details: v, effective: v._effective ?? '', remarks: v._remarks ?? '', known: { ...d.known, client_name: org?.name ?? '', insurer_name: f.insurer, endorsement_type: f.type } }]);
  });
}
export const changed = () => new AppError('The insurance company’s format has just changed. Reload this page to get the new one.', 409);

// Administration --------------------------------------------------------------------
const formatField = field.and(z.object({ at: z.string().max(20), source: z.enum(Object.keys(SOURCES) as [Source, ...Source[]]).optional() }));
const looseKey = z.array(z.record(z.string(), z.unknown())).max(150, 'A format can have at most 150 fields');
/** Checks the administrator's list of fields and gives every field its key. */
function checkFieldList(raw: unknown, kind: Kind, layout: Layout): FormatField[] {
  const used: string[] = [], places = new Set<string>();
  const list = looseKey.parse(raw).map((r) => {
    const own = typeof r.key === 'string' && ['_effective', '_remarks'].includes(r.key) && !r.source ? r.key : '', at = String(r.at ?? '').trim();
    const f = formatField.parse({ ...r, ...(r.source && Array.isArray(r.options) ? { options: r.options.filter((o) => String(o).trim()) } : {}), at: kind === 'xlsx' ? at.toUpperCase() : at, key: r.source ? `auto_${used.length}` : own ? own.slice(1) : r.key }) as FormatField;
    if (!isPlace(kind, f.at)) throw new AppError(`"${f.label}": enter the place in the file as a cell like C5${layout.table ? ', or a column like C' : ''}.`);
    if (isColumn(f.at) && !layout.table) throw new AppError(`"${f.label}": this file has no list with column headings, so enter one cell, for example ${f.at}5.`);
    if (places.has(f.at)) throw new AppError(`Two fields use the same place in the file: ${f.at}.`); places.add(f.at);
    f.key = own || (used.includes(f.key) ? keyFrom(f.label, used) : f.key); if (own) { f.type = own === '_effective' ? 'date' : 'text'; if (own === '_effective') f.required = true; } used.push(f.key);
    if (f.source === 'fixed' && !f.options?.[0]) throw new AppError(`"${f.label}": enter the text that always stands there.`);
    if (f.source === 'action' && f.options?.length !== 3) throw new AppError(`"${f.label}": enter three codes, for an addition, a deletion and a change, for example A, D, C.`);
    if (f.type === 'select' && !f.source && !f.options?.length) throw new AppError(`"${f.label}" is a choice list. Enter its choices.`);
    return f;
  });
  if (!list.some((f) => !f.source)) throw new AppError('Mark at least one field as filled in by the client.');
  return list;
}
const settle = (layout: Layout, fields: FormatField[]): Layout => (fields.some((f) => isColumn(f.at)) ? layout : { ...layout, table: undefined });
const SAMPLE: Record<Field['type'], string> = { text: 'Example', textarea: 'Example text', number: '100000', date: '2027-01-15', select: '', email: 'name@example.com', phone: '9876543210' };

const body = z.object({ insurerId: z.uuid(), typeIds: z.array(z.uuid()).min(1, 'Choose at least one type of endorsement').max(100), id: z.uuid().optional(), sheet: z.string().max(100).optional(), fields: z.unknown().optional() });
/** The uploaded file, or the stored one when only the fields of an existing format are changed. */
async function source(tx: Tx, id: string | undefined, up: Upload | undefined): Promise<Upload & { sheet?: string }> {
  if (up) { kindOf(up.name); const p = fileProblem(up.name, up.data); if (p) throw new AppError(p); return up; }
  const f = id && await tx.one<Format>('SELECT * FROM insurer_formats WHERE id = $1', [id]); if (!f) throw new AppError('Choose the insurance company’s format file.');
  return { name: f.file_name, data: await load(f.storage_key), sheet: f.layout.sheet };
}
const namesOf = async (tx: Tx, ids: string[]) => (await tx.all<{ name: string }>('SELECT name FROM endorsement_types WHERE id = ANY($1::uuid[])', [ids])).map((t) => t.name);
/** The chosen sheet, or the one that fits the type of endorsement. */
const pick = (want: string | undefined, types: string[]) => (sheets: string[]) => { if (want && !sheets.includes(want)) throw new AppError(`The sheet "${want}" is not in this file.`); return want ?? sheetFor(sheets, types); };
/** Reads a file and suggests its fields. Nothing is saved. */
export async function analyseFormat(a: Actor, raw: unknown, up?: Upload) {
  const d = body.parse(raw);
  return withCtx(a, async (tx) => {
    const file = await source(tx, d.id, up), kind = kindOf(file.name), types = await namesOf(tx, d.typeIds), { layout, spots, sheets } = await findPlaces(kind, file.data, pick(d.sheet ?? file.sheet, types));
    const known = (await tx.all<{ fields: Field[] }>('SELECT fields FROM endorsement_types ORDER BY (id = ANY($1::uuid[])) DESC, sort', [d.typeIds])).flatMap((t) => t.fields);
    const { fields, skipped } = suggest(spots, known, types);
    return { kind, fileName: file.name, table: !!layout.table, sheet: layout.sheet, sheets, skipped, examples: layout.table && kind === 'xlsx' ? layout.table.samples : 0, fields, view: await viewOf(kind, file.data, layout, fields.map((f) => f.at)) };
  });
}
/** The file with example answers, so the administrator can open it and check that everything lands in the right place. */
export async function sampleFormat(a: Actor, raw: unknown, up?: Upload): Promise<Upload> {
  const d = body.parse(raw);
  return withCtx(a, async (tx) => {
    const file = await source(tx, d.id, up), kind = kindOf(file.name), types = await namesOf(tx, d.typeIds), found = (await findPlaces(kind, file.data, pick(d.sheet ?? file.sheet, types))).layout, fields = checkFieldList(d.fields, kind, found), layout = settle(found, fields);
    const row = (i: number): Row => Object.fromEntries(fields.map((f) => [f.at, f.source ? { type: f.source === 'serial' || f.source === 'age' ? 'number' as const : 'text' as const, text: autoValue(f, fields, { ...SOURCES, serial: String(i + 1), today: today(), endorsement_type: types[0] }, Object.fromEntries(fields.map((q) => [q.key, SAMPLE[q.type]]))) } : { type: f.type, text: f.options?.[0] ?? (f.type === 'text' ? `${SAMPLE.text} ${f.label}` : SAMPLE[f.type]) }]));
    return { name: `Example ${file.name}`, data: await fillFile(kind, file.data, layout, fields.map((f) => f.at), layout.table ? [row(0), row(1)] : [row(0)]) };
  });
}
export async function saveFormat(a: Actor, raw: unknown, up?: Upload) {
  const d = body.parse(raw), { file, types } = await withCtx(a, async (tx) => ({ file: await source(tx, d.id, up), types: await namesOf(tx, d.typeIds) })), kind = kindOf(file.name), found = (await findPlaces(kind, file.data, pick(d.sheet ?? file.sheet, types))).layout;
  const fields = checkFieldList(d.fields, kind, found), layout = settle(found, fields), unclear = types.find((t) => !actionOf(t)), code = fields.find((f) => f.source === 'action');
  if (code && unclear) throw new AppError(`"${code.label}": the portal cannot tell whether "${unclear}" is an addition, a deletion or a change. Choose "Client answers" for this field, or leave that type out.`);
  const places = fields.map((f) => f.at), view = await viewOf(kind, file.data, layout, places);
  await fillFile(kind, file.data, layout, places, []); // a file that cannot be written is refused now, not when a client submits
  const asked = fields.filter((f) => !f.source).map(({ source: _, ...f }) => f), questions = asked.some((f) => f.key === '_effective') ? asked : [EFFECTIVE, ...asked];
  return withStored([file], ([s]) => withCtx(a, async (tx) => {
    if (!(await tx.one('SELECT 1 FROM insurance_companies WHERE id = $1', [d.insurerId]))) throw notFound('The insurance company');
    const only = await tx.all<{ type_id: string }>('SELECT type_id FROM insurance_company_types WHERE insurer_id = $1', [d.insurerId]);
    for (const t of d.typeIds) {
      await tx.run('UPDATE insurer_formats SET active = false WHERE insurer_id = $1 AND type_id = $2 AND active', [d.insurerId, t]);
      await tx.run(`INSERT INTO insurer_formats (insurer_id, type_id, version, kind, file_name, mime, size, sha256, storage_key, layout, fields, questions, view, created_by)
        SELECT $1::uuid, $2::uuid, coalesce(max(version), 0) + 1, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13 FROM insurer_formats WHERE insurer_id = $1 AND type_id = $2`,
      [d.insurerId, t, kind, s.fileName, s.mime, s.size, s.sha256, s.storageKey, JSON.stringify(layout), JSON.stringify(fields), JSON.stringify(questions), JSON.stringify(view), a.userId]);
      if (only.length && !only.some((x) => x.type_id === t)) await tx.run('INSERT INTO insurance_company_types (insurer_id, type_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [d.insurerId, t]);
    }
  }));
}
export const removeFormat = (a: Actor, id: string) => withCtx(a, async (tx) => { if (!(await tx.one('UPDATE insurer_formats SET active = false WHERE id = $1 AND active RETURNING id', [id]))) throw notFound('The format'); });
