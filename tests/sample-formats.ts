// Insurer files for the tests and for trying the portal. Invented, but laid out like real ones.
import ExcelJS from 'exceljs';
import JSZip from 'jszip';

const line = { style: 'thin' as const }, box = { top: line, left: line, bottom: line, right: line };
export async function memberList() {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Endorsement'), help = wb.addWorksheet('Read me'); help.addRow(['Send this file to the endorsement desk.']);
  ws.mergeCells('A1:I1'); ws.getCell('A1').value = 'SURAKSHA GENERAL INSURANCE - MEMBER ENDORSEMENT'; ws.getCell('A1').font = { bold: true, size: 14 };
  ws.getCell('A2').value = 'Policy No:'; ws.mergeCells('B2:D2'); ws.getCell('B2').border = box; ws.getCell('F2').value = 'Name of Insured:'; ws.mergeCells('G2:I2'); ws.getCell('G2').border = box;
  ws.getRow(4).values = ['Sr. No.', 'Employee ID *', 'Member Name *', 'Relationship *', 'Date of Birth *', 'Age', 'Date of Joining *', 'Sum Insured *', 'Remarks'];
  ws.getRow(4).eachCell((c) => { c.font = { bold: true }; c.border = box; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE699' } }; });
  ws.getRow(5).values = [1, 'EMP001', 'Sample Name', 'Self', new Date(Date.UTC(1990, 0, 1)), { formula: 'DATEDIF(E5,TODAY(),"Y")', result: 36 }, new Date(Date.UTC(2026, 0, 1)), 300000, ''];
  for (const c of 'ABCDEFGHI') ws.getCell(`${c}5`).border = box;
  for (const c of 'EG') ws.getCell(`${c}5`).numFmt = 'dd/mm/yyyy';
  ws.getCell('D5').dataValidation = { type: 'list', allowBlank: true, formulae: ['"Self,Spouse,Son,Daughter"'] };
  ws.getCell('A8').value = 'Note: requests without date of birth are not processed.';
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export async function addressForm() {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Form'); ws.getColumn(1).width = 30; ws.getColumn(2).width = 40;
  ws.mergeCells('A1:B1'); ws.getCell('A1').value = 'Request for change of address';
  [['Policy Number'], ['Insured Name'], ['Current Address'], ['New Address'], ['PIN Code'], ['Effective Date']].forEach(([l], i) => { ws.getCell(i + 3, 1).value = l; ws.getCell(i + 3, 1).border = box; ws.getCell(i + 3, 2).border = box; });
  ws.getCell('A10').value = 'Reason for change: ____________________'; ws.getCell('A12').value = 'For office use only';
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export async function wordLetter() {
  const r = (t: string, b = false) => `<w:r>${b ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`, p = (...x: string[]) => `<w:p>${x.join('')}</w:p>`, tc = (t: string) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${p(t ? r(t) : '')}</w:tc>`, tr = (...x: string[]) => `<w:tr>${x.map(tc).join('')}</w:tr>`, grid = '<w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>';
  // Word often splits one blank over several pieces of text
  const body = [p(r('NIRVAAN HEALTH INSURANCE', true)), p(r('Endorsement request form')), p(r('Date: ______')), p(r('Policy No.: ', true), r('____'), r('______'), r('   Name of Insured: '), r('____________')), p(r('Please make the following change from {{Effective Date}}.')),
    `<w:tbl>${grid}${tr('Contact Person', '')}${tr('Mobile Number', '')}</w:tbl>`, p(r('Members:')), `<w:tbl>${grid}${tr('S. No.', 'Employee ID', 'Member Name', 'Reason for Leaving')}${tr('1', '', '', '')}${tr('2', '', '', '')}</w:tbl>`, p(r('Authorised signatory'))].join('');
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`);
  return z.generateAsync({ type: 'nodebuffer' });
}
