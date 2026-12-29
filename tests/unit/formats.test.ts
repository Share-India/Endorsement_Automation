import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { actionOf, autoValue, guess, sheetFor, suggest, type FormatField } from '../../lib/format-fields';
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
test('old and unsupported files are refused with advice', () => { assert.throws(() => kindOf('a.doc'), /save it as \.docx/); assert.throws(() => kindOf('a.pdf'), /Excel or Word version/); });

const make = async (sheets: Record<string, unknown[][]>) => { const wb = new ExcelJS.Workbook(); for (const [n, rows] of Object.entries(sheets)) { const ws = wb.addWorksheet(n); rows.forEach((r) => ws.addRow(r)); } return Buffer.from(await wb.xlsx.writeBuffer()); };
const read = async (file: Buffer, type: string) => { const r = await findPlaces('xlsx', file, (s) => sheetFor(s, [type])), x = suggest(r.spots, [], [type]); return { ...r, ...x, f: Object.fromEntries(x.fields.map((q) => [q.at, q])) }; };
test('one file with a sheet per action: the right sheet, mandatory notes, pre-filled text and value lists', async () => {
  const head = ['Sr_No', 'EndorsementType', 'Member_Name', 'Date_of_Birth', 'Gender', 'Relationship', 'Employee_Code', 'Date of deletion'], must = [null, 'Mandatory', 'Mandatory', 'Mandatory (DD/MMM/YYYY)', 'Mandatory', null, 'Mandatory if required to change', 'Mandatory'];
  const file = await make({ Add: [must, head, ...Array(5).fill([null, 'Addition of member'])], Del: [must, head, ...Array(3).fill([null, 'Deletion of member'])], Correction: [must, head, [null, 'Change in DOB'], [null, 'Change in Name']], Description: [['All fields in text format'], [null, 'Gender', 'Relationship'], [null, 'Male', 'Self'], [null, 'Female', 'Spouse']] });
  const add = await read(file, 'Addition of Member'), del = await read(file, 'Deletion of Member'), cor = await read(file, 'Correction of Member Details');
  assert.deepEqual([add.layout.sheet, del.layout.sheet, cor.layout.sheet], ['Add', 'Del', 'Correction']); assert.deepEqual([add.f.B.source, add.f.B.options, del.f.B.options], ['fixed', ['Addition of member'], ['Deletion of member']]); assert.deepEqual([cor.f.B.type, cor.f.B.options], ['select', ['Change in DOB', 'Change in Name']]);
  assert.deepEqual([add.f.D.type, add.f.D.required, add.f.F.required, add.f.G.required, add.f.E.options, add.f.F.options], ['date', true, false, false, ['Male', 'Female'], ['Self', 'Spouse']]); assert.deepEqual([add.skipped.map((s) => s.at), del.f.H.required], [['H'], true]);
  const out = await fillFile('xlsx', file, add.layout, ['B', 'C', 'D'], [{ B: { type: 'text', text: 'Addition of member' }, C: { type: 'text', text: 'Asha' }, D: { type: 'date', text: '1992-08-15' } }]), ws = await sheet(out, 'Add');
  assert.deepEqual([ws.getCell('B3').value, ws.getCell('C3').value, ws.getCell('D3').value, ws.getCell('B4').value], ['Addition of member', 'Asha', '15/Aug/1992', null]);
});
test('codes in headings, the member’s name, the age and the insurer’s own columns', async () => {
  const file = await make({ Sheet1: [['Policy No', 'A- Addition \n D - Deletion\nC -Change *', 'Employee no *', 'Insured Name', 'Gender \nM-Male ; F- Female*', 'Date of Birth "DD/MM/YYYY" #*', 'Age', 'Date of Joining**', 'Date of Leaving**', 'Annual Premium']] }), a = await read(file, 'Addition of Member'), d = await read(file, 'Deletion of Member');
  assert.deepEqual([a.f.A.source, a.f.B.source, a.f.G.source], ['policy_number', 'action', 'age']); assert.deepEqual([a.f.D.source, a.f.D.required], [undefined, true]); assert.deepEqual([a.f.E.label, a.f.E.options, a.f.E.help, a.f.F.label], ['Gender', ['M', 'F'], 'M = Male, F = Female', 'Date of Birth']);
  assert.deepEqual([a.f.H.required, d.f.H.required, d.f.I.required], [true, false, true]); assert.deepEqual([a.skipped.map((s) => s.at), d.skipped.map((s) => s.at)], [['I', 'J'], ['J']]);
  const code = (t: string) => autoValue(a.f.B, a.fields, { endorsement_type: t }, {}); assert.deepEqual(['Addition of Member', 'Deletion of Member', 'Change in Name', 'Other'].map(code), ['A', 'D', 'C', '']); assert.equal(actionOf('Addition / Deletion of Location'), null);
  assert.equal(autoValue(a.f.G, a.fields, {}, { [a.f.F.key]: '1990-08-15', _effective: '2027-08-14' }), '36'); assert.equal(autoValue(a.f.G, a.fields, {}, { [a.f.F.key]: '1990-08-15', _effective: '2027-08-15' }), '37');
});
test('an old .xls file is filled in place and stays an .xls', async () => {
  const file = fs.readFileSync('tests/fixtures/old-format.xls'), r = await read(file, 'Deletion of Member'); assert.deepEqual([r.layout.sheet, r.layout.table!.footer, r.f.C.options, r.f.D.type, r.f.D.required], ['Deletion', 25, ['Male', 'Female'], 'date', true]);
  const rows = Array.from({ length: 30 }, (_, i): Row => ({ A: { type: 'text', text: `C-${i}` }, B: { type: 'text', text: 'Ashá ₹ & Co' }, D: { type: 'date', text: '2027-01-15' }, E: { type: 'number', text: '500000' } })), out = await fillFile('xlsx', file, r.layout, ['A', 'B', 'D', 'E'], rows);
  assert.equal(out.subarray(0, 4).toString('hex'), 'd0cf11e0'); const back = await readExcel(out, { ...r.layout, table: { ...r.layout.table! } }, ['A', 'B', 'D', 'E'], 500);
  assert.equal(back.length, 30); assert.deepEqual([back[29].values.A, back[29].values.B, (back[29].values.D as Date).toISOString().slice(0, 10), back[29].values.E], ['C-29', 'Ashá ₹ & Co', '2027-01-15', 500000]);
  await assert.rejects(findPlaces('xlsx', Buffer.concat([file.subarray(0, 8), Buffer.alloc(3000)])), /could not be read/);
});
