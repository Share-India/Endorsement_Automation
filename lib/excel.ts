import ExcelJS from 'exceljs';

type Cell = string | number | Date | null | undefined;
export type SheetSpec = { name: string; columns: string[]; rows: Cell[][] };
/** A plain, styled workbook. Text stays text, so a value like "=1+1" can never run as a formula. */
export async function makeWorkbook(sheets: SheetSpec[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Share India Insurance Brokers';
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
    styleHeader(ws.addRow(s.columns));
    s.rows.forEach((r) => ws.addRow(r.map((c) => c ?? '')));
    s.columns.forEach((c, i) => { ws.getColumn(i + 1).width = Math.min(48, Math.max(c.length + 4, ...s.rows.slice(0, 200).map((r) => String(r[i] ?? '').length + 2))); });
    if (s.rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.columns.length } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export function styleHeader(row: ExcelJS.Row) {
  row.height = 22;
  row.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1F3A' } }; c.alignment = { vertical: 'middle' }; });
}
