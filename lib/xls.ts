// Old Excel files (.xls, BIFF8). Reads one into the same workbook object as .xlsx, and fills cells inside the original file, so the insurer gets its own .xls back.
import CFB from 'cfb';
import ExcelJS from 'exceljs';

type Rec = { t: number; d: Buffer };
/** `more` are the records that belong to a formula: its shared part and its text result. */
type Cell = { r: number; c: number; xf: number; rec: Rec; more: Rec[] };
export type XlsValue = { text: string } | { number: number; format?: string };
export type XlsEdit = { r: number; c: number; like?: number; value: XlsValue | null };
export const isXls = (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));
const T = { BOF: 0x809, EOF: 10, BLANK: 0x201, MULBLANK: 0xbe, NUMBER: 0x203, RK: 0x27e, MULRK: 0xbd, SSTLABEL: 0xfd, LABEL: 0x204, RSTRING: 0xd6, BOOL: 0x205, FORMULA: 6, STRING: 0x207, ROW: 0x208, MERGE: 0xe5, CONTINUE: 0x3c, SST: 0xfc, XF: 0xe0, FORMAT: 0x41e, FONT: 0x31, SHEET: 0x85, DIM: 0x200, COL: 0x7d, INDEX: 0x20b, DBCELL: 0xd7, EXTSST: 0xff, XFCRC: 0x87c, XFEXT: 0x87d, DV: 0x1be };
const CELLS = new Set([T.BLANK, T.NUMBER, T.RK, T.SSTLABEL, T.LABEL, T.RSTRING, T.BOOL, T.FORMULA]), PART = new Set([0x4bc, 0x221, 0x236, T.STRING]);
const BUILT: Record<number, string> = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 14: 'mm-dd-yy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 22: 'm/d/yy h:mm', 49: '@' };
export const isDateFormat = (code: string) => /[dy]/i.test(code.replace(/General|\[.*?\]|"[^"]*"|\\./g, ''));

const u16 = (...n: number[]) => { const b = Buffer.alloc(n.length * 2); n.forEach((x, i) => b.writeUInt16LE(x, i * 2)); return b; };
const text = (d: Buffer, at: number, n: number, wide: boolean) => (wide ? d.toString('utf16le', at, at + n * 2) : d.toString('latin1', at, at + n));
const raw = (r: Rec) => Buffer.concat([u16(r.t, r.d.length), r.d]);
const rk = (v: number) => { const b = Buffer.alloc(8); let x: number; if (v & 2) x = v >> 2; else { b.writeInt32LE(v & ~3, 4); x = b.readDoubleLE(0); } return v & 1 ? x / 100 : x; };

/** The shared text table. A text can continue in the next record, which then starts with a new "wide letters" flag. */
function sharedTexts(parts: Buffer[]) {
  const out: string[] = []; if (!parts.length) return out;
  let p = 0, at = 8; const total = parts[0].readUInt32LE(4), roll = () => { while (p < parts.length && at >= parts[p].length) { at -= parts[p].length; p++; } }, byte = () => { roll(); return parts[p][at++]; }, word = () => byte() | (byte() << 8);
  const skip = (n: number) => { while (n > 0) { roll(); if (p >= parts.length) return; const k = Math.min(n, parts[p].length - at); at += k; n -= k; } };
  while (out.length < total) {
    roll(); if (p >= parts.length) break;
    let left = word(), flags = byte(), s = ''; const runs = flags & 8 ? word() : 0, ext = flags & 4 ? word() + word() * 65536 : 0;
    while (left > 0) { if (at >= parts[p].length) { p++; at = 0; if (p >= parts.length) break; flags = parts[p][at++]; } const w = flags & 1, k = Math.min(left, (parts[p].length - at) >> w); s += text(parts[p], at, k, !!w); at += k << w; left -= k; }
    skip(runs * 4 + ext); out.push(s);
  }
  return out;
}
function open(data: Buffer) {
  const box = CFB.read(data, { type: 'buffer' }), entry = CFB.find(box, 'Workbook'); if (!entry) throw new Error('not BIFF8');
  const s = Buffer.from(entry.content as Uint8Array), recs: (Rec & { at: number })[] = [];
  for (let i = 0; i + 4 <= s.length;) { const t = s.readUInt16LE(i), n = s.readUInt16LE(i + 2); if (i + 4 + n > s.length || (!t && !n)) break; recs.push({ t, d: s.subarray(i + 4, i + 4 + n), at: i }); i += 4 + n; }
  if (recs[0]?.t !== T.BOF || recs[0].d.readUInt16LE(0) !== 0x600) throw new Error('not BIFF8');
  const cut = recs.findIndex((r) => r.t === T.EOF) + 1, globals: Rec[] = recs.slice(0, cut); if (globals.some((r) => r.t === 0x2f)) throw new Error('has a password');
  const sheets = globals.filter((r) => r.t === T.SHEET).map((rec) => { const pos = rec.d.readUInt32LE(0); return { rec, pos, state: rec.d[4] & 3, isSheet: rec.d[5] === 0, name: text(rec.d, 8, rec.d[6], !!(rec.d[7] & 1)), recs: [] as Rec[] }; });
  for (const r of recs.slice(cut)) { const own = sheets.filter((x) => x.pos <= r.at).sort((a, b) => b.pos - a.pos)[0]; own?.recs.push(r); }
  const sst = globals.findIndex((r) => r.t === T.SST), parts: Buffer[] = []; for (let i = sst; i >= 0 && (i === sst || globals[i]?.t === T.CONTINUE); i++) parts.push(globals[i].d);
  const formats: Record<number, string> = { ...BUILT }; for (const r of globals) if (r.t === T.FORMAT) formats[r.d.readUInt16LE(0)] = text(r.d, 5, r.d.readUInt16LE(2), !!(r.d[4] & 1));
  const xfs = globals.filter((r) => r.t === T.XF).map((r) => r.d), fonts = globals.filter((r) => r.t === T.FONT).map((r) => r.d.readUInt16LE(6) >= 700);
  return { box, entry, globals, sheets, texts: sharedTexts(parts), formats, xfs, fonts, codeOf: (xf: number) => (xfs[xf] ? formats[xfs[xf].readUInt16LE(2)] ?? 'General' : 'General'), epoch: globals.find((r) => r.t === 0x22)?.d.readUInt16LE(0) ? 24107 : 25569 };
}
type Book = ReturnType<typeof open>;
/** Splits a sheet into its cells and everything before and after them. */
function split(recs: Rec[]) {
  const before: Rec[] = [], after: Rec[] = [], rows: Rec[] = [], cells: Cell[] = []; let depth = 0, seen = false;
  const add = (r: number, c: number, xf: number, rec: Rec) => cells.push({ r, c, xf, rec, more: [] });
  for (const x of recs) {
    const { t, d } = x; if (t === T.BOF) depth++; if (t === T.EOF) depth--;
    if (depth === 1) {
      if (t === T.INDEX || t === T.DBCELL) continue; // positions inside the file, only a shortcut for Excel
      if (t === T.ROW) { rows.push(x); seen = true; continue; }
      if (CELLS.has(t)) { add(d.readUInt16LE(0), d.readUInt16LE(2), d.readUInt16LE(4), x); seen = true; continue; }
      if (t === T.MULBLANK) { const r = d.readUInt16LE(0), c = d.readUInt16LE(2); for (let i = 0; 4 + i * 2 < d.length - 2; i++) { const xf = d.readUInt16LE(4 + i * 2); add(r, c + i, xf, { t: T.BLANK, d: u16(r, c + i, xf) }); } seen = true; continue; }
      if (t === T.MULRK) { const r = d.readUInt16LE(0), c = d.readUInt16LE(2); for (let i = 0; 4 + i * 6 < d.length - 2; i++) { const xf = d.readUInt16LE(4 + i * 6); add(r, c + i, xf, { t: T.RK, d: Buffer.concat([u16(r, c + i, xf), d.subarray(6 + i * 6, 10 + i * 6)]) }); } seen = true; continue; }
      if (seen && cells.length && (PART.has(t) || (t === T.CONTINUE && !after.length))) { cells[cells.length - 1].more.push(x); continue; }
    }
    (seen ? after : before).push(x);
  }
  return { before, after, rows, cells };
}
function valueOf(b: Book, x: Cell): string | number | boolean | null {
  const { t, d } = x.rec;
  if (t === T.SSTLABEL) return b.texts[d.readUInt32LE(6)] ?? ''; if (t === T.LABEL || t === T.RSTRING) return text(d, 9, d.readUInt16LE(6), !!(d[8] & 1));
  if (t === T.NUMBER) return d.readDoubleLE(6); if (t === T.RK) return rk(d.readInt32LE(6)); if (t === T.BOOL) return d[7] ? null : !!d[6];
  if (t !== T.FORMULA) return null;
  if (d.readUInt16LE(12) !== 0xffff) return d.readDoubleLE(6);
  if (d[6] === 1) return !!d[8]; const s = d[6] === 0 && x.more.find((m) => m.t === T.STRING)?.d; return s ? text(s, 3, s.readUInt16LE(0), !!(s[2] & 1)) : null;
}
/** The choices of a drop-down that lists them directly. */
function choices(d: Buffer) {
  if ((d.readUInt32LE(0) & 15) !== 3) return null; let at = 4;
  for (let i = 0; i < 4; i++) { const n = d.readUInt16LE(at), w = d[at + 2] & 1; at += 3 + (n << w); }
  const n = d.readUInt16LE(at), f = d.subarray(at + 4, at + 4 + n); at += 4 + n; at += 4 + d.readUInt16LE(at);
  return f[0] === 0x17 ? { list: text(f, 3, f[1], !!(f[2] & 1)).split('\0').join(','), on: Array.from({ length: d.readUInt16LE(at) }, (_, i) => [2, 4, 6, 8].map((o) => d.readUInt16LE(at + o + i * 8))) } : null;
}
export function readXls(data: Buffer): ExcelJS.Workbook {
  const b = open(data), wb = new ExcelJS.Workbook();
  for (const s of b.sheets.filter((x) => x.isSheet)) {
    const ws = wb.addWorksheet(s.name, { state: s.state ? 'hidden' : 'visible' }), { cells, before, after } = split(s.recs);
    for (const x of cells) {
      if (x.r > 5000 || x.c > 250) continue;
      const c = ws.getCell(x.r + 1, x.c + 1), xf = b.xfs[x.xf], code = b.codeOf(x.xf); let v: ExcelJS.CellValue = valueOf(b, x);
      if (typeof v === 'number' && isDateFormat(code)) v = new Date(Math.round((v - b.epoch) * 864e5));
      if (x.rec.t === T.FORMULA) v = { formula: '0', result: v as any }; // only that there is a formula matters here
      if (xf) { const f = xf.readUInt16LE(0), e = xf.readUInt16LE(10), line = (n: number) => ((e >> n) & 15 ? { style: 'thin' as const } : undefined); c.style = { numFmt: code, font: { bold: !!b.fonts[f > 4 ? f - 1 : f] }, border: { left: line(0), right: line(4), top: line(8), bottom: line(12) } }; }
      if (v !== null) c.value = v;
    }
    for (const { t, d } of [...before, ...after]) {
      if (t === T.MERGE) for (let i = 0; i < d.readUInt16LE(0); i++) { const [r, r2, c, c2] = [2, 4, 6, 8].map((o) => d.readUInt16LE(o + i * 8)); try { ws.mergeCells(r + 1, c + 1, r2 + 1, c2 + 1); } catch {} }
      if (t === T.DV) { const o = choices(d); if (o) for (const [r1, r2, c1, c2] of o.on) for (let r = r1; r <= Math.min(r2, r1 + 50); r++) for (let c = c1; c <= Math.min(c2, 250); c++) ws.getCell(r + 1, c + 1).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${o.list}"`] }; }
    }
  }
  return wb;
}
/** Changes cells of one sheet. Rows from `push.from` on move down by `push.by`. Cells with a formula are never overwritten. Rows and columns count from 1. */
export function editXls(data: Buffer, sheet: string, edits: XlsEdit[], push = { from: 0, by: 0 }): Buffer {
  const b = open(data), target = b.sheets.find((s) => s.isSheet && s.name === sheet); if (!target) throw new Error('no sheet');
  const { before, after, rows, cells } = split(target.recs), move = (r: number) => (push.by && r + 1 >= push.from ? r + push.by : r);
  const map = new Map<string, Cell>(cells.map((x) => { const r = move(x.r); if (r !== x.r) { x.rec = { t: x.rec.t, d: Buffer.concat([u16(r), x.rec.d.subarray(2)]) }; x.r = r; } return [`${r},${x.c}`, x]; }));
  const rowRecs = new Map(rows.map((x) => { const r = move(x.d.readUInt16LE(0)); return [r, { t: x.t, d: Buffer.concat([u16(r), x.d.subarray(2)]) }]; })), cols = [...before, ...after].filter((x) => x.t === T.COL).map((x) => x.d);
  const newXf: Buffer[] = [], newFmt: Rec[] = [], made = new Map<string, number>();
  const dated = (xf: number, code: string) => {
    const key = `${xf}|${code}`; if (made.has(key)) return made.get(key)!;
    let id = +(Object.entries(b.formats).find(([, c]) => c === code)?.[0] ?? -1); if (id < 0) { id = Math.max(200, ...Object.keys(b.formats).map((n) => +n + 1)); b.formats[id] = code; newFmt.push({ t: T.FORMAT, d: Buffer.concat([u16(id, code.length), Buffer.from([0]), Buffer.from(code, 'latin1')]) }); }
    const d = Buffer.from(b.xfs[xf]); d.writeUInt16LE(id, 2); d[9] |= 4; newXf.push(d); const n = b.xfs.length + newXf.length - 1; made.set(key, n); return n;
  };
  for (const e of edits) {
    const r = e.r - 1, c = e.c - 1, key = `${r},${c}`, old = map.get(key); if (old?.rec.t === T.FORMULA) continue;
    let xf = old?.xf ?? (e.like ? map.get(`${e.like - 1},${c}`)?.xf : undefined) ?? cols.find((d) => d.readUInt16LE(0) <= c && c <= d.readUInt16LE(2))?.readUInt16LE(6) ?? 15; if (!old && !e.value) continue;
    let rec: Rec = { t: T.BLANK, d: u16(r, c, xf) };
    if (e.value && 'number' in e.value) { if (e.value.format) xf = dated(xf, e.value.format); const n = Buffer.alloc(8); n.writeDoubleLE(e.value.number); rec = { t: T.NUMBER, d: Buffer.concat([u16(r, c, xf), n]) }; }
    else if (e.value) { const s = e.value.text.slice(0, 4000); rec = { t: T.LABEL, d: Buffer.concat([u16(r, c, xf, s.length), Buffer.from([1]), Buffer.from(s, 'utf16le')]) }; }
    map.set(key, { r, c, xf, rec, more: [] });
  }
  const list = [...map.values()].sort((x, y) => x.r - y.r || x.c - y.c), maxR = Math.max(0, ...list.map((x) => x.r)) + 1, maxC = Math.max(0, ...list.map((x) => x.c)) + 1;
  const fix = (x: Rec): Rec => {
    if (x.t === T.DIM) { const d = Buffer.from(x.d); d.writeUInt32LE(Math.max(maxR, d.readUInt32LE(4)), 4); d.writeUInt16LE(Math.max(maxC, d.readUInt16LE(10)), 10); return { t: x.t, d }; }
    if (x.t === T.MERGE && push.by) { const d = Buffer.from(x.d); for (let i = 0; i < d.readUInt16LE(0); i++) for (const o of [2, 4]) d.writeUInt16LE(move(d.readUInt16LE(o + i * 8)), o + i * 8); return { t: x.t, d }; }
    return x;
  };
  target.recs = [...before.map(fix), ...[...rowRecs].sort((x, y) => x[0] - y[0]).map((x) => x[1]), ...list.flatMap((x) => [x.rec, ...x.more]), ...after.map(fix)];
  const lastXf = b.globals.findLastIndex((r) => r.t === T.XF), lastFmt = b.globals.findLastIndex((r) => r.t === T.FORMAT), fmtAt = lastFmt < 0 ? b.globals.findIndex((r) => r.t === T.XF) - 1 : lastFmt;
  const globals = b.globals.flatMap((r, i) => [r, ...(i === fmtAt ? newFmt : []), ...(i === lastXf ? newXf.map((d) => ({ t: T.XF, d })) : [])]).filter((r) => r.t !== T.EXTSST && !(newXf.length && (r.t === T.XFCRC || r.t === T.XFEXT)));
  let at = globals.reduce((n, r) => n + 4 + r.d.length, 0); const bodies: Buffer[] = [];
  for (const s of [...b.sheets].sort((x, y) => x.pos - y.pos)) { const body = Buffer.concat(s.recs.filter((r) => r.t !== T.INDEX && r.t !== T.DBCELL).map(raw)), d = Buffer.from(s.rec.d); d.writeUInt32LE(at, 0); globals[globals.indexOf(s.rec)] = { t: T.SHEET, d }; bodies.push(body); at += body.length; }
  const content = Buffer.concat([...globals.map(raw), ...bodies]); b.entry.content = content; b.entry.size = content.length;
  return Buffer.from(CFB.write(b.box, { type: 'buffer' }) as Uint8Array);
}
