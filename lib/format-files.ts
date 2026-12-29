// Reads an insurance company's own Excel or Word file, finds the places to fill in, and fills them in.
// The original file is changed in place (only the cells and blanks concerned), so its design, logo and formulas stay as they are.
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { AppError } from './errors';
import type { Field } from './fields';

/** `at` is where a value goes. Excel: "C" a column of the list, "C5" a cell, "C5_" the blank inside the text of a cell. Word: "col2" a column of the list, "c0.1.2" a table cell, "p4.0" a blank in a paragraph. */
export type Spot = { at: string; label: string; options?: string[]; isDate?: boolean };
export type Layout = { sheet?: string; table?: { header: number; first: number; samples: number; footer: number; footerText: string; index?: number; columns: Record<string, string> } };
export type Seg = string | { at: string };
export type ViewCell = { s: Seg[]; cs?: number; rs?: number; b?: boolean };
export type View = ({ p: Seg[] } | { t: ViewCell[][] })[];
export type Kind = 'xlsx' | 'docx';
export type Value = { text: string; type: Field['type'] };
/** One record: the value for each place. */
export type Row = Record<string, Value>;

const MAX_LABEL = 80;
export const isColumn = (at: string) => /^([A-Z]{1,3}|col\d+)$/.test(at);
export const isPlace = (kind: Kind, at: string) => (kind === 'xlsx' ? /^[A-Z]{1,3}([1-9]\d{0,4}_?)?$/ : /^(col\d+|c\d+\.\d+\.\d+|p\d+\.\d+)$/).test(at);
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
export const cleanLabel = (s: string) => tidy(s.replace(/[*:]+/g, ' ').replace(/[-–.\s]+$/, ''));
const same = (a: string, b: string) => cleanLabel(a).toLowerCase() === cleanLabel(b).toLowerCase();
const num = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const letters = (n: number): string => (n > 26 ? letters(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));
const BLANK = /\{\{\s*([^{}]{1,80}?)\s*\}\}|_{3,}|\.{5,}|…{2,}/g;
const unreadable = () => new AppError('This file could not be read. Open it in Excel or Word, save it as .xlsx or .docx without a password, and try again.');
const safe = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');

export const plain = (v: ExcelJS.CellValue): unknown => {
  if (v == null || v instanceof Date || typeof v !== 'object') return v;
  if ('richText' in v) return v.richText.map((r) => r.text).join('');
  if ('text' in v) return plain(v.text as ExcelJS.CellValue);     // hyperlink, for example an email address
  if ('result' in v) return plain(v.result as ExcelJS.CellValue); // formula
  return '';
};

// XML helpers -------------------------------------------------------------------
type El = any;
const kids = (e: El, name?: string): El[] => { const o: El[] = []; for (let c = e.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && (!name || c.localName === name)) o.push(c); return o; };
const all = (e: El, name: string): El[] => Array.from(e.getElementsByTagNameNS('*', name));
const parse = (s: string): El => new DOMParser().parseFromString(s, 'text/xml');
const print = (d: El) => new XMLSerializer().serializeToString(d);
/** A new element with the same namespace and prefix as an existing one. */
const make = (like: El, name: string) => like.ownerDocument.createElementNS(like.namespaceURI, like.prefix ? `${like.prefix}:${name}` : name);
const openZip = async (data: Buffer, part: string) => { const z = await JSZip.loadAsync(data).catch(() => { throw unreadable(); }); if (!z.file(part)) throw unreadable(); return z; };
const save = (z: JSZip) => z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });

// Excel -------------------------------------------------------------------------
async function book(data: Buffer) { const wb = new ExcelJS.Workbook(); try { await wb.xlsx.load(data as any); } catch { throw unreadable(); } return wb; }
/** A sheet as text, with merged cells resolved. */
function grid(ws: ExcelJS.Worksheet) {
  const rows = Math.min(ws.rowCount, 400), cols = Math.min(ws.columnCount, 120), merges = new Map<string, { r: number; c: number; r2: number; c2: number }>();
  for (const m of ((ws.model as any).merges ?? []) as string[]) { const x = m.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/); if (!x) continue; const b = { r: +x[2], c: num(x[1]), r2: +x[4], c2: num(x[3]) }; for (let r = b.r; r <= Math.min(b.r2, rows + 1); r++) for (let c = b.c; c <= Math.min(b.c2, cols + 1); c++) merges.set(`${r},${c}`, b); }
  const box = (r: number, c: number) => merges.get(`${r},${c}`) ?? { r, c, r2: r, c2: c };
  const own = (r: number, c: number) => { const v = plain(ws.getCell(r, c).value); return v instanceof Date ? v.toISOString().slice(0, 10) : tidy(String(v ?? '')); };
  /** Empty for the covered part of a merged cell. */
  const text = (r: number, c: number) => { const b = box(r, c); return b.r === r && b.c === c ? own(r, c) : ''; };
  return { rows, cols, box, text, own };
}
function listOptions(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, r: number, c: number) {
  const f = ws.getCell(r, c).dataValidation; if (f?.type !== 'list' || typeof f.formulae?.[0] !== 'string') return undefined;
  const s = f.formulae[0]; let out: string[] = [];
  if (s.startsWith('"')) out = s.replace(/^"|"$/g, '').split(','); else {
    let ref = s.replace(/^=/, ''); if (!/[:$]/.test(ref)) ref = (wb.definedNames as any).getRanges?.(ref)?.ranges?.[0] ?? '';
    const m = ref.match(/^(?:'?(.+?)'?!)?\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/), from = m && (m[1] ? wb.getWorksheet(m[1]) : ws);
    if (m && from) for (let y = +m[3]; y <= Math.min(+m[5], +m[3] + 200); y++) for (let x = num(m[2]); x <= num(m[4]); x++) out.push(String(plain(from.getCell(y, x).value) ?? ''));
  }
  out = [...new Set(out.map(tidy).filter((x) => x && x.length <= 100))]; return out.length && out.length <= 100 ? out : undefined;
}
const asLabel = (s: string) => s.length > 0 && s.length <= MAX_LABEL && /[a-z]/i.test(s) && !/^\d[\d\s/.,-]*$/.test(s);

function findExcel(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet): { layout: Layout; spots: Spot[] } {
  const g = grid(ws), spots: Spot[] = [];
  // The heading row of a list: the longest unbroken run of short texts. The first one wins, because example rows below can be as long.
  let best: { r: number; cells: { c: number; label: string }[] } = { r: 0, cells: [] };
  for (let r = 1; r <= Math.min(g.rows, 80); r++) {
    let run: { c: number; label: string }[] = [];
    for (let c = 1; c <= g.cols + 1; c++) {
      const b = g.box(r, c), label = c > g.cols ? '' : g.own(b.r, b.c);
      if (label && b.c < c) continue; // right part of a merged heading
      if (asLabel(label) && !BLANK.test(label)) run.push({ c, label }); else { if (run.length > best.cells.length) best = { r, cells: run }; run = []; }
      BLANK.lastIndex = 0;
    }
  }
  let layout: Layout = { sheet: ws.name };
  if (best.cells.length >= 3 && new Set(best.cells.map((x) => x.label.toLowerCase())).size >= 3) {
    const first = Math.max(...best.cells.map((x) => g.box(best.r, x.c).r2)) + 1, at = best.cells.map((x) => x.c), need = Math.max(2, Math.ceil(at.length * 0.4));
    const filled = (r: number) => at.filter((c) => g.text(r, c)); let r = first;
    while (r <= g.rows) { const f = filled(r); if (f.length >= need || (f.length === 1 && /^\d{1,4}\.?$/.test(g.text(r, f[0])))) r++; else break; }
    let foot = r; while (foot <= g.rows && !Array.from({ length: g.cols }, (_, i) => g.text(foot, i + 1)).some(Boolean)) foot++;
    const footer = foot <= g.rows ? foot : 0;
    layout.table = { header: best.r, first, samples: r - first, footer, footerText: footer ? Array.from({ length: g.cols }, (_, i) => g.text(footer, i + 1)).find(Boolean)! : '', columns: Object.fromEntries(best.cells.map((x) => [letters(x.c), x.label])) };
    for (const x of best.cells) if (!ws.getCell(first, x.c).formula) spots.push({ at: letters(x.c), label: x.label, options: listOptions(wb, ws, first, x.c), isDate: /[dy]/i.test((ws.getCell(first, x.c).numFmt ?? '').replace(/\[.*?\]|"[^"]*"/g, '')) });
  }
  // Single cells: "Policy No: | (empty)" or "Policy No: ______"
  const end = layout.table ? layout.table.header - 1 : g.rows, cells: Spot[] = [];
  for (let r = 1; r <= end; r++) for (let c = 1; c <= g.cols; c++) {
    const label = g.text(r, c); if (!label) continue;
    const inside = [...label.matchAll(BLANK)][0];
    if (inside) { const l = inside[1] ?? label.slice(0, inside.index); if (asLabel(l)) cells.push({ at: `${letters(c)}${r}_`, label: l }); continue; }
    if (!asLabel(label)) continue;
    let n = g.box(r, c).c2 + 1; if (g.text(r, n) === ':') n = g.box(r, n).c2 + 1;
    if (n > g.cols + 1 || g.own(g.box(r, n).r, g.box(r, n).c)) continue;
    const b = ws.getCell(r, n).border, boxed = !!(b?.bottom || b?.right || b?.top), marked = /[:*]\s*$/.test(label) || g.text(r, g.box(r, c).c2 + 1) === ':';
    if (marked || boxed) cells.push({ at: `${letters(n)}${r}`, label, options: listOptions(wb, ws, r, n), isDate: /[dy]/i.test((ws.getCell(r, n).numFmt ?? '').replace(/General|\[.*?\]|"[^"]*"/g, '')) });
  }
  return { layout, spots: [...cells, ...spots] };
}
function viewExcel(wb: ExcelJS.Workbook, layout: Layout, places: Set<string>): View {
  const ws = wb.getWorksheet(layout.sheet!)!, g = grid(ws), t = layout.table, out: ViewCell[][] = [];
  const last = Math.max(1, ...Array.from({ length: g.cols }, (_, i) => i + 1).filter((c) => places.has(letters(c)) || Array.from({ length: g.rows }, (_, r) => r + 1).some((r) => g.text(r, c) || places.has(`${letters(c)}${r}`))));
  for (let r = 1; r <= g.rows || (t && r <= t.first); r++) {
    if (t && r > t.first && (!t.footer || r < t.footer)) continue;
    const row: ViewCell[] = []; let any = false;
    for (let c = 1; c <= last; c++) {
      const b = g.box(r, c); if (b.r !== r || b.c !== c) continue;
      const L = letters(c), txt = t && r === t.first ? '' : g.text(r, c); let s: Seg[] = txt ? [txt] : [];
      if (t && r === t.first && places.has(L)) s = [{ at: L }];
      else if (places.has(`${L}${r}`)) s = [{ at: `${L}${r}` }];
      else if (places.has(`${L}${r}_`)) { const m = [...txt.matchAll(BLANK)][0]; s = m ? [txt.slice(0, m.index), { at: `${L}${r}_` }, txt.slice(m.index + m[0].length)].filter(Boolean) as Seg[] : [txt, { at: `${L}${r}_` }]; }
      if (s.length) any = true;
      row.push({ s, ...(b.c2 > c ? { cs: Math.min(b.c2, last) - c + 1 } : {}), ...(b.r2 > r && !(t && r >= t.first) ? { rs: b.r2 - r + 1 } : {}), ...(ws.getCell(r, c).font?.bold ? { b: true } : {}) });
    }
    if (any || row.some((c) => c.rs)) out.push(row);
    if (out.length > 120) break;
  }
  return [{ t: out }];
}
/** The client's completed copy of the insurer's list. Values are returned per place; single cells are repeated on every row. */
export async function readExcel(data: Buffer, layout: Layout, places: string[], max: number): Promise<{ row: number; values: Record<string, unknown> }[]> {
  const wb = await book(data), t = layout.table!, ws = wb.getWorksheet(layout.sheet!);
  if (!ws) throw new AppError(`The sheet "${layout.sheet}" is missing. Download the insurance company's format from this page, fill it in, and upload it.`);
  const g = grid(ws);
  for (const [L, want] of Object.entries(t.columns)) { const b = g.box(t.header, num(L)), got = g.own(b.r, b.c); if (!same(got, want)) throw new AppError(`Column ${L} should be "${tidy(want)}" but is "${got || '(empty)'}". Use the format downloaded from this page and do not change its columns.`); }
  const val = (r: number, L: string) => plain(ws.getCell(r, num(L)).value), columns = places.filter(isColumn), once = Object.fromEntries(places.filter((p) => !isColumn(p) && !p.endsWith('_')).map((p) => { const [, L, r] = p.match(/^([A-Z]+)(\d+)$/)!; return [p, val(+r, L)]; }));
  const out: { row: number; values: Record<string, unknown> }[] = [];
  for (let r = t.first; r <= ws.rowCount; r++) {
    if (t.footerText && Array.from({ length: g.cols }, (_, i) => tidy(String(plain(ws.getCell(r, i + 1).value) ?? ''))).find(Boolean) === t.footerText) break;
    const values = Object.fromEntries(columns.map((L) => [L, val(r, L)]));
    if (Object.values(values).every((v) => v == null || String(v).trim() === '')) continue;
    if (out.length >= max) throw new AppError(`The file has more than ${max} records. Split it into smaller files.`);
    out.push({ row: r, values: { ...once, ...values } });
  }
  return out;
}

/** The formula as Excel writes it when it is copied down by some rows: E5 becomes E6, $E$5 and texts stay. */
const down = (f: string, by: number) => f.split(/("[^"]*"|'[^']*')/).map((s, i) => i % 2 ? s : s.replace(/(?<![A-Za-z0-9_.])(\$?[A-Z]{1,3})(\d+)(?![\d(A-Za-z_.])/g, (_, L, n) => L + (+n + by))).join('');
async function fillExcel(data: Buffer, layout: Layout, places: string[], rows: Row[]) {
  const z = await openZip(data, 'xl/workbook.xml'), xml = async (p: string) => parse(await z.file(p)!.async('string'));
  const wb = await xml('xl/workbook.xml'), rid = all(wb, 'sheet').find((s) => s.getAttribute('name') === layout.sheet), rel = all(await xml('xl/_rels/workbook.xml.rels'), 'Relationship').find((r) => r.getAttribute('Id') === Array.from(rid?.attributes ?? []).map((a: any) => a).find((a: any) => a.localName === 'id' && a.prefix)?.value);
  if (!rel) throw unreadable();
  const target = rel.getAttribute('Target') as string, path = target.startsWith('/') ? target.slice(1) : `xl/${target}`, doc = await xml(path), body = all(doc, 'sheetData')[0], t = layout.table;
  const shared = z.file('xl/sharedStrings.xml') ? all(await xml('xl/sharedStrings.xml'), 'si').map((s) => all(s, 't').map((x) => x.textContent).join('')) : [];
  const styles = z.file('xl/styles.xml') ? await xml('xl/styles.xml') : null, dateStyles = new Map<string, string>();
  const dateStyle = (s: string) => {
    if (!styles) return s; if (dateStyles.has(s)) return dateStyles.get(s)!;
    const xfs = all(styles, 'cellXfs')[0], list = kids(xfs, 'xf'), xf = list[+s || 0], id = +(xf?.getAttribute('numFmtId') ?? 0);
    let fmts = all(styles, 'numFmts')[0]; const code = (fmts ? kids(fmts, 'numFmt') : []).find((n: El) => +n.getAttribute('numFmtId') === id)?.getAttribute('formatCode') ?? '';
    if ((id >= 14 && id <= 17) || id === 22 || /[dy]/i.test(code.replace(/\[.*?\]|"[^"]*"/g, ''))) { dateStyles.set(s, s); return s; }
    let own = fmts && kids(fmts, 'numFmt').find((n: El) => n.getAttribute('formatCode') === 'dd-mm-yyyy');
    if (!own) { if (!fmts) { fmts = make(xfs, 'numFmts'); styles.documentElement.insertBefore(fmts, styles.documentElement.firstChild); } own = make(xfs, 'numFmt'); own.setAttribute('numFmtId', String(Math.max(200, ...kids(fmts, 'numFmt').map((n: El) => +n.getAttribute('numFmtId') + 1)))); own.setAttribute('formatCode', 'dd-mm-yyyy'); fmts.appendChild(own); fmts.setAttribute('count', String(kids(fmts, 'numFmt').length)); }
    const copy = xf ? xf.cloneNode(true) : make(xfs, 'xf'); copy.setAttribute('numFmtId', own.getAttribute('numFmtId')); copy.setAttribute('applyNumberFormat', '1'); xfs.appendChild(copy); xfs.setAttribute('count', String(list.length + 1)); dateStyles.set(s, String(list.length)); return String(list.length);
  };
  const rowMap = new Map<number, El>(kids(body, 'row').map((r) => [+r.getAttribute('r'), r]));
  // More records than the space above the notes under the list: move the notes down
  const push = t?.footer ? Math.max(0, rows.length - (t.footer - t.first)) : 0;
  if (push) {
    for (const [n, r] of [...rowMap].sort((a, b) => b[0] - a[0])) if (n >= t!.footer) { rowMap.delete(n); rowMap.set(n + push, r); r.setAttribute('r', String(n + push)); for (const c of kids(r, 'c')) c.setAttribute('r', c.getAttribute('r').replace(/\d+$/, String(n + push))); }
    for (const m of all(doc, 'mergeCell')) m.setAttribute('ref', m.getAttribute('ref').replace(/([A-Z]+)(\d+)/g, (_: string, L: string, n: string) => L + (+n >= t!.footer ? +n + push : n)));
  }
  const rowAt = (n: number) => { let r = rowMap.get(n); if (!r) { r = make(body, 'row'); r.setAttribute('r', String(n)); const after = Math.min(...[...rowMap.keys()].filter((k) => k > n)); body.insertBefore(r, isFinite(after) ? rowMap.get(after) : null); rowMap.set(n, r); } return r; };
  const cellAt = (L: string, n: number, add = true) => { const r = add ? rowAt(n) : rowMap.get(n); if (!r) return null; const list = kids(r, 'c'); let c = list.find((x) => x.getAttribute('r') === L + n); if (!c && add) { c = make(body, 'c'); c.setAttribute('r', L + n); r.insertBefore(c, list.find((x) => num(x.getAttribute('r').replace(/\d+/, '')) > num(L)) ?? null); } return c; };
  const clear = (c: El) => { kids(c).filter((x) => ['v', 'is'].includes(x.localName)).forEach((x) => c.removeChild(x)); c.removeAttribute('t'); };
  const read = (c: El) => { const v = kids(c, 'v')[0]?.textContent ?? ''; return c.getAttribute('t') === 's' ? shared[+v] ?? '' : kids(c, 'is')[0] ? all(c, 't').map((x) => x.textContent).join('') : v; };
  const put = (L: string, n: number, v: Value, like?: string) => {
    const c = cellAt(L, n)!; if (kids(c, 'f').length) return; // the insurer's own formula stays
    clear(c); if (!c.getAttribute('s') && like) c.setAttribute('s', like);
    const text = safe(v.text); if (!text) return;
    const day = v.type === 'date' && text.match(/^(\d{4})-(\d\d)-(\d\d)$/), value = make(body, 'v');
    if (day) { c.setAttribute('s', dateStyle(c.getAttribute('s') || '0')); value.appendChild(doc.createTextNode(String(Date.UTC(+day[1], +day[2] - 1, +day[3]) / 864e5 + 25569))); c.appendChild(value); }
    else if (v.type === 'number' && /^-?\d{1,15}(\.\d+)?$/.test(text)) { value.appendChild(doc.createTextNode(text)); c.appendChild(value); }
    else { c.setAttribute('t', 'inlineStr'); const is = make(body, 'is'), x = make(body, 't'); x.setAttribute('xml:space', 'preserve'); x.appendChild(doc.createTextNode(text)); is.appendChild(x); c.appendChild(is); }
  };
  if (t) for (let r = t.first; r < t.first + t.samples; r++) for (const L of Object.keys(t.columns)) { const c = cellAt(L, r, false); if (c && !kids(c, 'f').length) clear(c); }
  for (const p of places) {
    if (isColumn(p)) { const like = t && cellAt(p, t.first, false)?.getAttribute('s'); rows.forEach((v, i) => v[p] && put(p, t!.first + i, v[p], like || undefined)); continue; }
    const v = rows[0]?.[p], [, L, n, inside] = p.match(/^([A-Z]+)(\d+)(_?)$/)!; if (!v) continue;
    if (!inside) { put(L, +n, v); continue; }
    const old = read(cellAt(L, +n)!), shown = display(v); put(L, +n, { type: 'text', text: [...old.matchAll(BLANK)].length ? old.replace(new RegExp(BLANK.source), () => shown) : `${old} ${shown}` });
  }
  if (t) for (const L of Object.keys(t.columns)) { // a calculated column goes on for every record
    const from = cellAt(L, t.first, false), f = from && kids(from, 'f')[0]?.textContent; if (!f) continue;
    for (let i = 1; i < rows.length; i++) { const c = cellAt(L, t.first + i)!; if (kids(c, 'f').length) continue; clear(c); const x = make(body, 'f'); x.appendChild(doc.createTextNode(down(f, i))); c.appendChild(x); if (!c.getAttribute('s') && from.getAttribute('s')) c.setAttribute('s', from.getAttribute('s')); }
  }
  // Old results of formulas belong to the example rows. Excel works them out again when the file is opened.
  for (const c of all(body, 'c')) { const f = kids(c, 'f')[0]; if (f && !f.textContent.includes('[')) clear(c); }
  if (!all(wb, 'calcPr').length) { const after = ['definedNames', 'externalReferences', 'functionGroups', 'sheets'].map((n) => all(wb, n)[0]).find(Boolean); after.parentNode.insertBefore(make(after, 'calcPr'), after.nextSibling); }
  all(doc, 'dimension').forEach((d) => d.parentNode.removeChild(d));
  all(wb, 'calcPr').forEach((c) => c.setAttribute('fullCalcOnLoad', '1'));
  z.file(path, print(doc)); z.file('xl/workbook.xml', print(wb)); if (styles) z.file('xl/styles.xml', print(styles));
  return save(z);
}

// Word --------------------------------------------------------------------------
/** The text pieces of a paragraph, without those of a text box inside it. */
const pieces = (p: El) => all(p, 't').filter((x) => { let a = x.parentNode; while (a && a.localName !== 'p') a = a.parentNode; return a === p; });
const pText = (p: El) => pieces(p).map((x) => x.textContent).join('');
const cellText = (c: El) => tidy(all(c, 'p').map(pText).join(' '));
const parts = (doc: El) => ({ paras: all(doc, 'p'), tables: all(doc, 'tbl').map((t) => kids(t, 'tr').map((r) => kids(r, 'tc'))) });
const wordDoc = async (data: Buffer) => { const z = await openZip(data, 'word/document.xml'); return { z, doc: parse(await z.file('word/document.xml')!.async('string')) }; };

function findWord(doc: El): { layout: Layout; spots: Spot[] } {
  const { paras, tables } = parts(doc), spots: Spot[] = [], columns: Spot[] = [], layout: Layout = {};
  let best = { t: -1, r: -1, n: 2, blanks: 0 };
  tables.forEach((rows, t) => rows.forEach((cells, r) => {
    const labels = cells.map(cellText); if (labels.length <= best.n || !labels.every((x) => asLabel(x) || /^#$/.test(x))) return;
    let k = r + 1; while (rows[k]?.length === cells.length && rows[k].map(cellText).every((x) => !x || /^\d{1,3}\.?$/.test(x))) k++;
    if (k > r + 1) best = { t, r, n: labels.length, blanks: k - r - 1 };
  }));
  if (best.t >= 0) { const head = tables[best.t][best.r].map(cellText); layout.table = { index: best.t, header: best.r, first: best.r + 1, samples: best.blanks, footer: 0, footerText: '', columns: Object.fromEntries(head.map((l, i) => [`col${i}`, l])) }; head.forEach((label, i) => columns.push({ at: `col${i}`, label })); }
  const order = new Map<El, number>(paras.map((p, i) => [p, i])), found: { o: number; s: Spot }[] = [];
  paras.forEach((p, i) => { const text = pText(p); let from = 0; [...text.matchAll(BLANK)].forEach((m, n) => { const label = tidy(m[1] ?? text.slice(from, m.index).split(/[;|]|\s{3,}|\.\s/).filter((x) => x.trim()).pop() ?? ''); from = m.index + m[0].length; if (asLabel(label)) found.push({ o: i, s: { at: `p${i}.${n}`, label } }); }); });
  tables.forEach((rows, t) => rows.forEach((cells, r) => {
    if (t === best.t && r >= best.r && r <= best.r + best.blanks) return;
    let label = ''; cells.forEach((c, i) => { const x = cellText(c); if (x === ':') return;
      if (label && /^(_{3,}|\.{5,}|…{2,})$/.test(x)) { const p = all(c, 'p').find((q) => pText(q).trim())!; found.push({ o: order.get(p)!, s: { at: `p${order.get(p)}.0`, label } }); label = ''; return; } if (x) { label = asLabel(x) && !new RegExp(BLANK.source).test(x) ? x : ''; return; } if (label) found.push({ o: order.get(all(c, 'p')[0]) ?? 0, s: { at: `c${t}.${r}.${i}`, label } }); label = ''; });
  }));
  found.sort((a, b) => a.o - b.o).forEach((f) => spots.push(f.s));
  return { layout, spots: [...spots, ...columns] };
}
function viewWord(doc: El, layout: Layout, places: Set<string>): View {
  const { paras, tables } = parts(doc), order = new Map<El, number>(paras.map((p, i) => [p, i])), tbls = all(doc, 'tbl'), tab = layout.table, out: View = [];
  const segs = (p: El): Seg[] => { const text = pText(p), i = order.get(p), s: Seg[] = []; let from = 0; [...text.matchAll(BLANK)].forEach((m, n) => { const at = `p${i}.${n}`; if (!places.has(at)) return; if (m.index > from) s.push(text.slice(from, m.index)); s.push({ at }); from = m.index + m[0].length; }); if (text.slice(from).trim()) s.push(text.slice(from)); return s; };
  for (const e of kids(all(doc, 'body')[0])) {
    if (e.localName === 'p') { const s = segs(e); if (s.length) out.push({ p: s }); }
    if (e.localName !== 'tbl') continue;
    const t = tbls.indexOf(e), rows: ViewCell[][] = [];
    tables[t].forEach((cells, r) => {
      const list = tab?.index === t, first = list && r === tab!.first; if (list && r > tab!.first && r < tab!.first + tab!.samples) return;
      rows.push(cells.map((c, i) => { const span = +(all(c, 'gridSpan')[0]?.getAttribute('w:val') ?? 1), at = first ? `col${i}` : `c${t}.${r}.${i}`; return { s: places.has(at) ? [{ at }] : all(c, 'p').flatMap((p, k) => [...(k ? [' '] : []), ...segs(p)]), ...(span > 1 ? { cs: span } : {}), ...(list && r === tab!.header ? { b: true } : {}) }; }));
    });
    out.push({ t: rows });
  }
  return out.slice(0, 200);
}
async function fillWord(data: Buffer, layout: Layout, places: string[], rows: Row[]) {
  const { z, doc } = await wordDoc(data), { paras, tables } = parts(doc), t = layout.table, edits = new Map<number, [number, string][]>(), one = rows[0] ?? {};
  const write = (cell: El, v: Value) => {
    const p = all(cell, 'p')[0]; if (!p) return; pieces(p).forEach((x) => { x.textContent = ''; });
    const r = make(p, 'r'), look = kids(p, 'pPr')[0] && kids(kids(p, 'pPr')[0], 'rPr')[0] || all(p, 'rPr')[0]; if (look) { const c = make(p, 'rPr'); for (const k of kids(look)) if (!['ins', 'del', 'rPrChange'].includes(k.localName)) c.appendChild(k.cloneNode(true)); r.appendChild(c); }
    display(v).split('\n').forEach((line, i) => { if (i) r.appendChild(make(p, 'br')); const x = make(p, 't'); x.setAttribute('xml:space', 'preserve'); x.appendChild(doc.createTextNode(line)); r.appendChild(x); }); p.appendChild(r);
  };
  for (const at of places) {
    let m = at.match(/^c(\d+)\.(\d+)\.(\d+)$/); if (m) { const c = tables[+m[1]]?.[+m[2]]?.[+m[3]]; if (c && one[at]) write(c, one[at]); continue; }
    m = at.match(/^p(\d+)\.(\d+)$/); if (m && one[at]) edits.set(+m[1], [...(edits.get(+m[1]) ?? []), [+m[2], display(one[at]).replace(/\s*\n\s*/g, ', ')]]);
  }
  for (const [i, list] of edits) {
    const nodes = pieces(paras[i]), text = nodes.map((x) => x.textContent).join(''), found = [...text.matchAll(BLANK)];
    for (const [n, v] of list.sort((a, b) => b[0] - a[0])) {
      const m = found[n]; if (!m) continue; let pos = 0, done = false; const from = m.index, to = from + m[0].length;
      for (const x of nodes) { const s = x.textContent as string, a = Math.max(from - pos, 0), b = Math.min(to - pos, s.length); if (a < s.length && b > 0 && a < b) { x.textContent = s.slice(0, a) + (done ? '' : safe(v)) + s.slice(b); x.setAttribute('xml:space', 'preserve'); done = true; } pos += s.length; }
    }
  }
  if (t && rows.length) {
    const table = all(doc, 'tbl')[t.index!], lines = kids(table, 'tr'), blank = lines[t.first].cloneNode(true);
    const use = rows.map((_, i) => { if (i < t.samples) return lines[t.first + i]; const c = blank.cloneNode(true); table.insertBefore(c, lines[t.first + t.samples] ?? null); return c; });
    use.forEach((r, i) => { const cells = kids(r, 'tc'); for (const at of places.filter(isColumn)) if (rows[i][at] && cells[+at.slice(3)]) write(cells[+at.slice(3)], rows[i][at]); });
  }
  z.file('word/document.xml', print(doc)); return save(z);
}

// Both --------------------------------------------------------------------------
export const display = (v: Value) => (v.type === 'date' ? v.text.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$3-$2-$1') : safe(v.text));
export function kindOf(name: string): Kind {
  const x = name.split('.').pop()?.toLowerCase();
  if (x === 'xlsx' || x === 'docx') return x;
  throw new AppError(x === 'xls' || x === 'doc' ? `Open ${name} in ${x === 'xls' ? 'Excel' : 'Word'}, choose Save As, and save it as .${x}x. Then upload that file.` : 'Upload the format as an Excel (.xlsx) or Word (.docx) file. If the company only gave a PDF, ask it for the Excel or Word version.');
}
export async function findPlaces(kind: Kind, data: Buffer): Promise<{ layout: Layout; spots: Spot[] }> {
  if (kind === 'docx') return findWord((await wordDoc(data)).doc);
  const wb = await book(data), found = wb.worksheets.filter((w) => w.state === 'visible').map((w) => findExcel(wb, w));
  if (!found.length) throw unreadable();
  return found.reduce((a, b) => (b.spots.length > a.spots.length ? b : a));
}
export async function viewOf(kind: Kind, data: Buffer, layout: Layout, places: string[]): Promise<View> { return kind === 'docx' ? viewWord((await wordDoc(data)).doc, layout, new Set(places)) : viewExcel(await book(data), layout, new Set(places)); }
export const fillFile = (kind: Kind, data: Buffer, layout: Layout, places: string[], rows: Row[]): Promise<Buffer> => (kind === 'docx' ? fillWord(data, layout, places, rows) : fillExcel(data, layout, places, rows));
