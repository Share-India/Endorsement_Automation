import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { guess, type FormatField } from '../../lib/format-fields';
import { fillFile, findPlaces, kindOf, plain, readExcel, viewOf, type Row } from '../../lib/format-files';
import { addressForm, memberList, wordLetter } from '../sample-formats';

const fieldsOf = (spots: Awaited<ReturnType<typeof findPlaces>>['spots'], starred: boolean) => { const used: string[] = []; return spots.map((s) => { const f = guess(s, [], used, starred); used.push(f.key); return f; }); };
const by = (f: FormatField[]) => Object.fromEntries(f.map((x) => [x.at, x.source ?? x.type]));
const sheet = async (b: Buffer, n: string) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(b as any); return wb.getWorksheet(n)!; };
const words = async (b: Buffer) => (await (await JSZip.loadAsync(b)).file('word/document.xml')!.async('string')).replace(/<w:br\/>/g, '\n').replace(/<w:p\/>/g, '|').replace(/<\/w:p>/g, '|').replace(/<[^>]+>/g, '');

test('an Excel list: places, types and choices are recognised', async () => {
  const { layout, spots } = await findPlaces('xlsx', await memberList()), f = fieldsOf(spots, true);
  assert.deepEqual(by(f), { B2: 'policy_number', G2: 'insured_name', A: 'serial', B: 'text', C: 'text', D: 'select', E: 'date', G: 'date', H: 'number', I: 'text' });
  assert.deepEqual([layout.sheet, layout.table!.header, layout.table!.first, layout.table!.samples, layout.table!.footer], ['Endorsement', 4, 5, 1, 8]);
  assert.deepEqual(f.find((x) => x.at === 'D')!.options, ['Self', 'Spouse', 'Son', 'Daughter']);
  assert.equal(f.find((x) => x.at === 'B')!.required, true); assert.equal(f.find((x) => x.at === 'I')!.key, '_remarks');
});
test('an Excel list is filled: real dates and numbers, design kept, note moved down, formulas kept', async () => {
  const file = await memberList(), { layout } = await findPlaces('xlsx', file);
  const row = (i: number): Row => ({ B2: { type: 'text', text: 'SGI-1' }, A: { type: 'number', text: String(i + 1) }, B: { type: 'text', text: `=E${i}` }, C: { type: 'text', text: `Member & <${i}>` }, E: { type: 'date', text: '1992-08-15' }, F: { type: 'number', text: '99' }, G: { type: 'date', text: '2027-01-01' }, H: { type: 'number', text: '500000' }, I: { type: 'text', text: '' } });
  const ws = await sheet(await fillFile('xlsx', file, layout, ['B2', 'A', 'B', 'C', 'E', 'F', 'G', 'H', 'I'], Array.from({ length: 6 }, (_, i) => row(i))), 'Endorsement');
  assert.equal(ws.getCell('B2').value, 'SGI-1'); assert.equal(ws.getCell('B5').value, '=E0'); assert.equal(ws.getCell('C10').value, 'Member & <5>');
  assert.equal((ws.getCell('E10').value as Date).toISOString().slice(0, 10), '1992-08-15'); assert.equal(ws.getCell('H7').value, 500000); assert.equal(ws.getCell('F5').formula, 'DATEDIF(E5,TODAY(),"Y")'); assert.equal(ws.getCell('F10').formula, 'DATEDIF(E10,TODAY(),"Y")'); assert.equal(ws.getCell('F5').result, undefined);
  assert.equal(ws.getCell('B4').font?.bold, true); assert.equal(ws.getCell('C9').border?.top?.style, 'thin'); assert.match(String(ws.getCell('A11').value), /^Note:/); assert.match(String(ws.getCell('A1').value), /SURAKSHA/);
});
test('a blank Excel list goes to the client without the example rows, and is read back', async () => {
  const file = await memberList(), { layout } = await findPlaces('xlsx', file), blank = await fillFile('xlsx', file, layout, [], []), wb = new ExcelJS.Workbook(); await wb.xlsx.load(blank as any); const ws = wb.getWorksheet('Endorsement')!;
  assert.equal(plain(ws.getCell('B5').value) ?? '', '');
  assert.equal((await readExcel(blank, layout, ['B', 'C'], 500)).length, 0);
  ws.getCell('B5').value = 'E1'; ws.getCell('C5').value = 'Asha'; ws.getCell('B6').value = 'E2'; const done = Buffer.from(await wb.xlsx.writeBuffer());
  assert.deepEqual((await readExcel(done, layout, ['B', 'C'], 500)).map((r) => [r.row, r.values.B, r.values.C ?? null]), [[5, 'E1', 'Asha'], [6, 'E2', null]]);
  ws.getCell('C4').value = 'Other'; await assert.rejects(readExcel(Buffer.from(await wb.xlsx.writeBuffer()), layout, ['B'], 500), /Column C should be/);
  await assert.rejects(readExcel(done, layout, ['B'], 1), /more than 1 records/);
});
test('an Excel form with single cells', async () => {
  const file = await addressForm(), { layout, spots } = await findPlaces('xlsx', file), f = fieldsOf(spots, false);
  assert.equal(layout.table, undefined); assert.deepEqual(by(f), { B3: 'policy_number', B4: 'insured_name', B5: 'textarea', B6: 'textarea', B7: 'text', B8: 'date', A10_: 'textarea' });
  const ws = await sheet(await fillFile('xlsx', file, layout, f.map((x) => x.at), [{ B6: { type: 'textarea', text: '12 Ring Road\nSurat' }, B8: { type: 'date', text: '2027-01-15' }, A10_: { type: 'text', text: 'Moved $& office' } }]), 'Form');
  assert.equal(ws.getCell('B6').value, '12 Ring Road\nSurat'); assert.equal((ws.getCell('B8').value as Date).toISOString().slice(0, 10), '2027-01-15'); assert.equal(ws.getCell('B8').numFmt, 'dd-mm-yyyy'); assert.equal(ws.getCell('A10').value, 'Reason for change: Moved $& office');
});
test('a Word letter: blanks, table cells and a member list', async () => {
  const file = await wordLetter(), { layout, spots } = await findPlaces('docx', file), f = fieldsOf(spots, false);
  assert.deepEqual(by(f), { 'p2.0': 'today', 'p3.0': 'policy_number', 'p3.1': 'insured_name', 'p4.0': 'date', 'c0.0.1': 'text', 'c0.1.1': 'phone', col0: 'serial', col1: 'text', col2: 'text', col3: 'textarea' });
  const row = (i: number): Row => ({ 'p2.0': { type: 'text', text: '29 Dec 2026' }, 'p3.0': { type: 'text', text: 'NHI/1' }, 'p3.1': { type: 'text', text: 'Aarohan & Sons' }, 'p4.0': { type: 'date', text: '2027-01-15' }, 'c0.0.1': { type: 'text', text: 'Asha' }, col0: { type: 'number', text: String(i + 1) }, col1: { type: 'text', text: `E${i + 1}` }, col2: { type: 'text', text: `Member ${i + 1}` } });
  const t = await words(await fillFile('docx', file, layout, f.map((x) => x.at), [row(0), row(1), row(2)]));
  assert.match(t, /Date: 29 Dec 2026\|Policy No\.: NHI\/1 {3}Name of Insured: Aarohan &amp; Sons\|Please make the following change from 15-01-2027\./); assert.match(t, /Contact Person\|Asha\|Mobile Number\|\|/); assert.match(t, /1\|E1\|Member 1\|\|2\|E2\|Member 2\|\|3\|E3\|Member 3\|\|Authorised/);
});
test('the picture for the screen shows the text and every place', async () => {
  for (const [kind, file] of [['xlsx', await memberList()], ['xlsx', await addressForm()], ['docx', await wordLetter()]] as const) { const { layout, spots } = await findPlaces(kind, file), v = JSON.stringify(await viewOf(kind, file, layout, spots.map((s) => s.at))); for (const s of spots) assert.ok(v.includes(`{"at":"${s.at}"}`), `${s.at} ${s.label}`); assert.ok(!v.includes('Sample Name')); }
});
test('old and unsupported files are refused with advice', () => { assert.throws(() => kindOf('a.xls'), /save it as \.xlsx/); assert.throws(() => kindOf('a.pdf'), /Excel or Word version/); });
