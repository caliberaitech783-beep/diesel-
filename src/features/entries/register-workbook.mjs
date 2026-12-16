// A register as an Excel workbook that reads well and adds up:
//  · the company letterhead, then the column headings in bold white on blue, frozen so they stay in view;
//  · filter arrows on every heading; each column sized to its contents;
//  · quantities, amounts and rates as real numbers with Indian digit grouping, dates as real dates (dd-mm-yyyy);
//  · a bold Total row under the numbers; a second sheet with the filters the register was exported with.
// SheetJS (community) writes no bold, fills or frozen panes, so they are added to the written file's XML afterwards.
import XLSX from 'xlsx';
import { letterheadRows } from './letterhead.mjs';

const { utils, write, CFB } = XLSX;
const INDIAN = '[>=10000000]##\\,##\\,##\\,##0.00;[>=100000]##\\,##\\,##0.00;##,##0.00';
const numberColumn = name => /qty|quantity|litre|\(l\)|\(kl\)|amount|value|rate|₹|rs\.?\b|total|price|freight|tds|gst|shortage|balance|debit|credit|payable|paid|cost/i.test(name)
  && !/no\.?$|number|date|%|percent|code|gstin|pan|type|status|mode|reason|name/i.test(name);
const summed = name => numberColumn(name) && !/rate|price|balance/i.test(name);
const dayOf = value => {
  const text = String(value ?? '').trim();
  let m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(text);
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
};
const amountOf = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value ?? '').replace(/[₹,\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
};
const escapeXml = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// table: the heading row then the records. filters: [[label, value]] the export was made with.
export function registerWorkbook(table, { sheetName = 'Diesel Entries', filters = [] } = {}) {
  const [head = [], ...body] = table;
  const top = letterheadRows(), headRow = top.length, across = Math.max(1, head.length);
  const numeric = head.map(name => numberColumn(String(name)));
  const cells = body.map(row => head.map((name, index) => {
    const value = row[index];
    if (numeric[index]) { const amount = amountOf(value); if (amount !== null) return { t: 'n', v: amount, z: INDIAN }; }
    const day = /date|day|created|dt\b/i.test(String(name)) ? dayOf(value) : null;
    if (day) return { t: 'n', v: Math.round((day - Date.UTC(1899, 11, 30)) / 864e5), z: 'dd-mm-yyyy' };
    return { t: 's', v: String(value ?? '').slice(0, 32767) };
  }));
  const totals = body.length && numeric.some(Boolean) ? head.map((name, index) => {
    if (index === 0) return { t: 's', v: 'Total' };
    if (!summed(String(name))) return { t: 's', v: '' };
    const sum = cells.reduce((total, row) => total + (row[index].t === 'n' ? row[index].v : 0), 0);
    return { t: 'n', v: Math.round(sum * 100) / 100, z: INDIAN };
  }) : null;
  const sheet = utils.aoa_to_sheet([...top, head.map(String)]);
  utils.sheet_add_aoa(sheet, [...cells, ...(totals ? [totals] : [])], { origin: headRow + 1 });
  sheet['!merges'] = top.slice(0, -1).map((_, r) => ({ s: { r, c: 0 }, e: { r, c: across - 1 } }));
  const lastRow = headRow + body.length;
  sheet['!autofilter'] = { ref: utils.encode_range({ s: { r: headRow, c: 0 }, e: { r: Math.max(headRow, lastRow), c: across - 1 } }) };
  sheet['!cols'] = head.map((name, index) => {
    const longest = Math.max(String(name).length, ...body.slice(0, 500).map(row => String(row[index] ?? '').length));
    return { wch: Math.min(48, Math.max(10, longest + 2)) };
  });
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, sheet, sheetName.slice(0, 31));
  const about = utils.aoa_to_sheet([['Exported with these filters'], [], ...(filters.length ? filters : [['Filters', 'None: every record this person may see']]),
    [], ['Records', body.length], ['Exported on', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).replace(/\//g, '-') + ' IST']]);
  about['!cols'] = [{ wch: 22 }, { wch: 60 }];
  utils.book_append_sheet(workbook, about, 'Filters');
  return styled(write(workbook, { bookType: 'xlsx', type: 'buffer', compression: true }), { headRow, totalsRow: totals ? lastRow + 1 : null });
}

// Bold white headings on blue, a frozen heading row and a bold Total row, written into the file's XML.
function styled(buffer, { headRow, totalsRow }) {
  try {
    const zip = CFB.read(buffer, { type: 'buffer' });
    const part = path => CFB.find(zip, '/' + path) ?? CFB.find(zip, path);
    const stylesFile = part('xl/styles.xml'), sheetFile = part('xl/worksheets/sheet1.xml');
    if (!stylesFile || !sheetFile) return buffer;
    let styles = Buffer.from(stylesFile.content).toString('utf8');
    const count = (tag, xml) => Number(new RegExp(`<${tag} count="(\\d+)"`).exec(xml)?.[1] ?? 0);
    const fonts = count('fonts', styles), fills = count('fills', styles), xfs = count('cellXfs', styles);
    const indianId = /<numFmt numFmtId="(\d+)" formatCode="[^"]*10000000/.exec(styles)?.[1] ?? '4';
    styles = styles
      .replace(/<fonts count="\d+">([\s\S]*?)<\/fonts>/, (_, inner) => `<fonts count="${fonts + 2}">${inner}<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FF0B1F3A"/><name val="Calibri"/><family val="2"/></font></fonts>`)
      .replace(/<fills count="\d+">([\s\S]*?)<\/fills>/, (_, inner) => `<fills count="${fills + 2}">${inner}<fill><patternFill patternType="solid"><fgColor rgb="FF185FA5"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6F1FB"/><bgColor indexed="64"/></patternFill></fill></fills>`)
      .replace(/<cellXfs count="\d+">([\s\S]*?)<\/cellXfs>/, (_, inner) => `<cellXfs count="${xfs + 2}">${inner}<xf numFmtId="0" fontId="${fonts}" fillId="${fills}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="${indianId}" fontId="${fonts + 1}" fillId="${fills + 1}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/></cellXfs>`);
    let sheet = Buffer.from(sheetFile.content).toString('utf8');
    const headXf = xfs, totalXf = xfs + 1, row = headRow + 1;
    sheet = sheet.replace(new RegExp(`<row r="${row}"([^>]*)>([\\s\\S]*?)</row>`), (_, attrs, inner) =>
      `<row r="${row}"${attrs} ht="22" customHeight="1">${inner.replace(/<c r="([A-Z]+\d+)"( s="\d+")?/g, `<c r="$1" s="${headXf}"`)}</row>`);
    if (totalsRow !== null) sheet = sheet.replace(new RegExp(`<row r="${totalsRow + 1}"([^>]*)>([\\s\\S]*?)</row>`), (_, attrs, inner) =>
      `<row r="${totalsRow + 1}"${attrs}>${inner.replace(/<c r="([A-Z]+\d+)"( s="\d+")?/g, (cell, ref) => `<c r="${ref}" s="${totalXf}"`)}</row>`);
    sheet = sheet.replace(/<sheetView workbookViewId="0"\s*\/>/, `<sheetView workbookViewId="0"><pane ySplit="${row}" topLeftCell="A${row + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${row + 1}" sqref="A${row + 1}"/></sheetView>`);
    stylesFile.content = Buffer.from(styles, 'utf8'); stylesFile.size = stylesFile.content.length;
    sheetFile.content = Buffer.from(sheet, 'utf8'); sheetFile.size = sheetFile.content.length;
    return Buffer.from(CFB.write(zip, { type: 'buffer', fileType: 'zip', compression: true }));
  } catch { return buffer; }
}
export { escapeXml };
