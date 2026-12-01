// Reads the text of a supplier's invoice PDF and the details a Material In/Gate Entry needs from it.
// The reader handles PDFs whose pages hold plain text in standard fonts, as a supplier's billing system prints them.
// A scanned page, or text in a font with its own character codes, gives no lines and is entered by hand.
import { inflateSync } from 'node:zlib';

const latin = bytes => Buffer.from(bytes).toString('latin1');

// The drawing instructions of each page: uncompressed, or deflated.
function contents(bytes) {
  const found = [];
  for (let at = bytes.indexOf('stream'); at >= 0 && found.length < 400; at = bytes.indexOf('stream', at)) {
    if (bytes.subarray(at - 3, at).toString('latin1') === 'end') { at += 6; continue; }
    const start = at + (bytes[at + 6] === 13 ? 8 : 7), end = bytes.indexOf('endstream', start);
    if (end < 0) break;
    const head = latin(bytes.subarray(Math.max(0, at - 400), at)), dictionary = head.slice(head.lastIndexOf('obj'));
    at = end + 9;
    if (/\/Subtype\s*\/Image|\/Type\s*\/(XRef|ObjStm|Metadata)|\/FontFile/.test(dictionary)) continue;
    let body = bytes.subarray(start, end);
    if (/\/FlateDecode/.test(dictionary)) { try { body = inflateSync(body); } catch { continue; } }
    else if (/\/Filter/.test(dictionary)) continue;
    if (body.length <= 4_000_000 && body.includes('BT') && (body.includes('Tj') || body.includes('TJ'))) found.push(latin(body));
  }
  return found;
}

const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
// One string operand: (literal) with escapes, or <hex>.
function literal(source, at) {
  let depth = 1, text = '', i = at + 1;
  for (; i < source.length && depth; i++) {
    const char = source[i];
    if (char === '\\') {
      const next = source[++i];
      if (/[0-7]/.test(next)) { let octal = next; while (octal.length < 3 && /[0-7]/.test(source[i + 1])) octal += source[++i]; text += String.fromCharCode(parseInt(octal, 8)); }
      else if (next !== '\n' && next !== '\r') text += escapes[next] ?? next;
    } else if (char === '(') { depth++; text += char; }
    else if (char === ')') { if (--depth) text += char; }
    else text += char;
  }
  return [text, i];
}
function hex(source, at) {
  const end = source.indexOf('>', at), digits = source.slice(at + 1, end).replace(/\s/g, '');
  let text = '';
  for (let i = 0; i < digits.length; i += 2) text += String.fromCharCode(parseInt(digits.slice(i, i + 2).padEnd(2, '0'), 16));
  return [text, end + 1];
}

// Each piece of text with where it sits on the page.
function pieces(source) {
  const items = [], stack = [];
  let x = 0, y = 0, lineX = 0, lineY = 0, size = 10, leading = 0, i = 0;
  const put = text => { if (text.trim()) items.push({ x, y, size, text }); x += text.length * size * 0.5; };
  while (i < source.length) {
    const char = source[i];
    if (/\s/.test(char)) { i++; continue; }
    if (char === '%') { while (i < source.length && source[i] !== '\n' && source[i] !== '\r') i++; continue; }
    if (char === '(') { const [text, next] = literal(source, i); stack.push(text); i = next; continue; }
    if (char === '<' && source[i + 1] !== '<') { const [text, next] = hex(source, i); stack.push(text); i = next; continue; }
    if (char === '[') {
      const parts = []; i++;
      while (i < source.length && source[i] !== ']') {
        if (source[i] === '(') { const [text, next] = literal(source, i); parts.push(text); i = next; }
        else if (source[i] === '<') { const [text, next] = hex(source, i); parts.push(text); i = next; }
        else { const number = /^-?[\d.]+/.exec(source.slice(i, i + 20)); if (number) { if (Number(number[0]) < -250) parts.push(' '); i += number[0].length; } else i++; }
      }
      stack.push(parts.join('')); i++; continue;
    }
    const token = /^[^\s()<>\[\]%]+/.exec(source.slice(i, i + 40))?.[0] ?? source[i];
    i += token.length;
    if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(token)) { stack.push(Number(token)); continue; }
    if (token[0] === '/') { stack.push(token); continue; }
    const numbers = count => stack.slice(-count).map(Number);
    if (token === 'BT') { x = y = lineX = lineY = 0; }
    else if (token === 'Tf') size = Math.abs(Number(stack.at(-1))) || size;
    else if (token === 'TL') leading = Number(stack.at(-1)) || 0;
    else if (token === 'Td' || token === 'TD') { const [dx, dy] = numbers(2); if (token === 'TD') leading = -dy; lineX += dx; lineY += dy; x = lineX; y = lineY; }
    else if (token === 'Tm') { const [, , , , e, f] = numbers(6); lineX = x = e; lineY = y = f; }
    else if (token === 'T*') { lineY -= leading; x = lineX; y = lineY; }
    else if (token === 'Tj' || token === 'TJ') { if (typeof stack.at(-1) === 'string') put(stack.at(-1)); }
    else if (token === "'" || token === '"') { lineY -= leading; x = lineX; y = lineY; if (typeof stack.at(-1) === 'string') put(stack.at(-1)); }
    stack.length = 0;
  }
  return items;
}

// The page as lines of text, top to bottom, with a wide gap kept between columns.
export function pdfLines(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return [];
  const lines = [];
  for (const source of contents(bytes)) {
    const rows = [];
    for (const item of pieces(source)) {
      const row = rows.find(line => Math.abs(line.y - item.y) <= 2.5) ?? rows[rows.push({ y: item.y, items: [] }) - 1];
      row.items.push(item);
    }
    for (const row of rows.sort((first, second) => second.y - first.y)) {
      let text = '', end = -Infinity;
      for (const item of row.items.sort((first, second) => first.x - second.x)) {
        const gap = item.x - end;
        text += (text ? (gap > item.size * 2.2 ? '   ' : gap > item.size * 0.15 && !/\s$/.test(text) ? ' ' : '') : '') + item.text;
        end = item.x + item.text.length * item.size * 0.5;
      }
      // Characters outside plain Latin text mean a font this reader cannot follow; such a line is left out.
      if (text.trim() && !/[\x00-\x08\x0e-\x1f]/.test(text)) lines.push(text.replace(/[ \t]+$/, ''));
    }
  }
  return lines;
}

const number = value => { const text = String(value ?? '').replaceAll(',', '').trim(), figure = Number(text); return text && Number.isFinite(figure) ? figure : undefined; };
const isoDate = (day, month, year) => year + '-' + month + '-' + day;

// What a Material In/Gate Entry takes from an oil company's tax invoice, as far as the page states it.
// Rates are per litre, as the purchase order holds them; the invoice prints the basic rate per kilolitre.
export function invoiceDetails(lines) {
  const page = lines.join('\n'), find = pattern => pattern.exec(page);
  const word = label => find(new RegExp(label + '\\s*[:.]?\\s*([^\\n]*?)(?= {3}|\\n|$)', 'i'))?.[1]?.trim() || undefined;
  const invoiceDay = find(/Date of Invoice\s*:?\s*(\d{2})[.\/-](\d{2})[.\/-](\d{4})/i);
  const removal = find(/Time of removal of goods\s*:?\s*(\d{2})[.\/-](\d{2})[.\/-](\d{4})\s+(\d{2}:\d{2})/i);
  // The goods line: serial, delivery number, description, batch, packages, quantity in KL, rate per KL, value.
  const goods = find(/^\s*\d+\s+(\d{6,})\s+.*?\s([\d,]+\.\d{3})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s*$/m);
  const kl = number(goods?.[2]), perLitre = pattern => number(find(pattern)?.[1]);
  const cst = find(/\bCST\s+([\d.]+)\s*%\s+([\d,]+\.\d{2})/i);
  const supplier = lines.map(line => line.trim()).find(line => /^[A-Z][A-Z .&()-]{3,80}\b(LIMITED|LTD\.?)$/.test(line) && !/CALIBER/.test(line));
  const details = {
    supplierName: supplier,
    invoiceNo: find(/Invoice No\.?\s*[:.]?\s*([A-Z0-9][A-Z0-9\/-]{1,39})/i)?.[1],
    invoiceDate: invoiceDay ? isoDate(invoiceDay[1], invoiceDay[2], invoiceDay[3]) : undefined,
    dispatchAt: removal ? removal[1] + '-' + removal[2] + '-' + removal[3] + ' ' + removal[4] : undefined,
    dcpiNo: find(/DCPI No\s*:?\s*(\d{4,20})/i)?.[1],
    deliveryNo: goods?.[1], invoiceKl: kl,
    invoiceAmount: number(find(/Total Value of Goods\s*:?\s*([\d,]+\.\d{2})/i)?.[1]),
    vehicleNo: find(/Vehicle Registration No\.?\s*:?\s*([A-Z]{2}\s?\d{1,2}\s?[A-Z]{1,3}\s?\d{4})\b/i)?.[1]?.replace(/\s/g, '').toUpperCase(),
    transporter: word("Transporter'?s Name"),
    lrNo: find(/LR \/ RR \/ BL NO(?: & Date)?\s*:?\s*([A-Z0-9\/-]{3,40})/i)?.[1],
    shipmentNo: find(/Shipment Number\s*:?\s*(\d{4,20})/i)?.[1],
    sealNos: find(/Seal No\s*:?\s*([A-Z0-9][A-Z0-9, \/-]{2,118})/i)?.[1]?.trim(),
    driverName: word('Driver Name'),
    driverLicence: find(/Licen[sc]e no\.?\s*:?\s*([A-Z0-9-]{6,25})/i)?.[1],
    loadingDensity: number(find(/Density@15c\s*:?\s*([\d.]+)/i)?.[1]),
    loadingTemperature: number(find(/Loading Temperature\s*:?\s*([\d.]+)/i)?.[1]),
    rateBasic: goods && number(goods[3]) !== undefined ? Math.round(number(goods[3]) / 1000 * 1e5) / 1e5 : undefined,
    rateExcise: perLitre(/Basic Excise Duty\s+([\d.]+)\s*Rs\/L/i),
    rateAddlExcise: perLitre(/Addl\.?\s*Duty of Excise[^\n]*?([\d.]+)\s*Rs\/L/i),
    rateSpecial: perLitre(/Special Add(?:itional|l)?\.?\s*Duty\s+([\d.]+)\s*Rs\/L/i),
    rateAid: perLitre(/AID Cess\s+([\d.]+)\s*Rs\/L/i),
    rateCstPercent: number(cst?.[1]),
    rateCst: cst && kl ? Math.round(number(cst[2]) / (kl * 1000) * 1e5) / 1e5 : undefined,
  };
  return Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined && value !== ''));
}

// An uploaded invoice: its details when it is a readable PDF, and why not otherwise.
export function readInvoiceFile(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return { read: false, reason: 'photo' };
  const details = invoiceDetails(pdfLines(bytes));
  return Object.keys(details).length >= 3 ? { read: true, details } : { read: false, reason: 'unreadable' };
}
