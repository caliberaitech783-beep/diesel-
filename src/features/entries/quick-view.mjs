// Quick view: the main facts of a document, shown in a side panel when its number is clicked on another page (a GRN
// on its Purchase Bill, say), so it can be checked without leaving the page. The full record is one click away.
import { basicRate as orderBasicRate } from './supplier-bills.mjs';
import { purchaseOrderFigures } from './purchase-order-pdf.mjs';
import { freightTypeName, inHouseTransporter } from './freight-modes.mjs';
import { byId } from './catalog.mjs';
import { formatIndentNumber, indentStatus } from './indent-details.mjs';
import { entrySites } from './entry-sites.mjs';
import { statusTone } from './status-tone.mjs';
import { voucherLines } from './voucher.mjs';

const text = value => typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
const dmy = day => /^\d{4}-\d{2}-\d{2}/.test(day ?? '') ? String(day).slice(0, 10).split('-').reverse().join('-') : '';
const num = value => typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : undefined;
const litres = value => num(value) === undefined ? '' : num(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' L';
const rupees = value => num(value) === undefined ? '' : '₹ ' + num(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rate = value => num(value) === undefined || !Number.isFinite(num(value)) ? '' : '₹ ' + num(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) + ' / L';
const per = (amount, qty) => num(amount) !== undefined && num(qty) > 0 ? num(amount) / num(qty) : undefined;
const numberOf = value => value ? formatIndentNumber(value) : '';

// The facts of each kind of document, in the order a person checks them.
function facts(doc, all) {
  const d = doc.data ?? {}, r = doc.result ?? {};
  const find = id => all.find(row => row.id === id);
  const supplier = text(r.supplier) || text(d.supplier) || text(d.party);
  const vehicle = text(r.vehicle) || text(d.vehicleNo) || text(d.vehicle);
  switch (doc.type) {
    case 'E1': return [['Quantity', litres(r.litres ?? d.litres ?? d.quantity)], ['Sanctioned', litres(r.sanctioned ?? d.sanction)], ['Required by', dmy(d.requiredDate ?? r.requiredDate)]];
    case 'E2': return [['Supplier', supplier], ['Indent', numberOf(find(d.indent)?.number)], ['Quantity', litres(r.litres)], ['Basic rate', rate(r.basicRate ?? per(r.basic, r.litres) ?? orderBasicRate(doc))],
      ['Landed rate', rate(r.landedRate ?? (purchaseOrderFigures(doc).landed || undefined))], ['PO value', rupees(r.value ?? r.amount)], ['Freight type', text(freightTypeName(d))],
      ['Transporter', text(d.transporter === inHouseTransporter.code ? inHouseTransporter.name : d.transporter)], ['Vehicle', text(d.vehicleNo)], ['Expected delivery', dmy(d.deliveryDate)]];
    case 'E4': return [['Purchase order', numberOf(find(d.po)?.number)], ['Quantity', litres(d.litres)], ['Vehicle', vehicle], ['Expected delivery', dmy(d.deliveryDate)]];
    case 'E18': return [['Supplier', supplier], ['Vehicle', vehicle], ['Invoice No.', text(d.invoiceNo) || text(d.refDocNo)], ['Invoice qty', litres(d.invoiceQty ?? r.invoiceQty)]];
    case 'E7': return [['Supplier', supplier], ['Purchase order', numberOf(find(d.po)?.number)], ['Material In', text(d.materialIn)], ['Vehicle', vehicle],
      ['Invoice No.', text(d.refDocNo)], ['Invoice qty', litres(r.invoiced ?? r.invoiceLitres)], ['Received', litres(r.received)], ['Accepted', litres(r.accepted)],
      ['Shortage', litres(r.shortage)], ['Rate', rate(per(r.value, r.received))], ['Diesel value', rupees(r.value)], ['Freight', [text(d.freightType), rupees(r.freightCost)].filter(Boolean).join(' · ')],
      ['GRN voucher', text(r.voucher?.number)]];
    case 'E8': return [['Party', supplier], ['Bill No.', text(d.bill)], ['Bill date', dmy(d.billDate)], ['GRN', text(r.grnNumber) || numberOf(find(d.grn)?.number)],
      ['Quantity', litres(r.challanQty ?? r.passLitres)], ['P.B. amount', rupees(r.pbAmount ?? r.amount)], ['TDS', rupees(r.tds)], ['Net balance', rupees(r.netBalance)],
      ['Posting date', dmy(d.passDate)], ['Purchase voucher', text(r.voucher?.number)], ['TDS voucher', text(r.tdsVoucher?.number)]];
    case 'E9': return d.grn ? [['GRN', numberOf(find(d.grn)?.number)], ['Bill No.', text(d.bill)], ['Amount', rupees(r.amount)]]
      : [['Transporter', text(d.party)], ['Bill No.', text(d.bill)], ['Trips', text(Array.isArray(d.trips) ? d.trips.length : '')], ['Net Payable', rupees(r.net ?? r.amount)]];
    case 'E3': return [['Party', supplier], ['Amount', rupees(r.amount)], ['Mode', text(d.mode)], ['Bank', text(d.bank)]];
    case 'E21': {
      const lines = voucherLines(d.lines);
      return [['Voucher type', text(d.voucherType)], ['Auto Ref', text(d.autoRef)], ['Total', rupees(r.total)],
        ...lines.slice(0, 8).map(line => [line.side + ' · ' + line.account, rupees(line.amount)]), ['Narration', text(d.narration)]];
    }
    case 'E11': return [['Vehicle', vehicle], ['Shift', text(d.shift)], ['Storage', text(d.storage) || text(d.bowser)], ['Quantity', litres(r.litres ?? d.litres)], ['Amount', rupees(r.amount)]];
    case 'E25': return [['Transporter', text(d.party)], ['Vehicle', text(d.vehicle)], ['Storage', text(d.storage)], ['Quantity', litres(d.litres)], ['Amount charged', rupees(r.amount)]];
    case 'E19': return [['From', text(d.toSite)], ['To', text(d.fromSite)], ['Requested', litres(d.litres)], ['Dispatched', litres(r.dispatch?.qty)], ['Received', litres(r.receipt?.qty)]];
    default: return [['Party', supplier], ['Vehicle', vehicle], ['Quantity', litres(r.litres ?? r.accepted ?? d.litres)], ['Amount', rupees(r.amount ?? r.value)]];
  }
}

export function quickView(doc, all = []) {
  return {
    href: '/entries/record/' + doc.id,
    name: byId[doc.type]?.name ?? doc.type,
    number: numberOf(doc.number) || 'Not numbered',
    status: indentStatus(doc),
    tone: statusTone(doc.status),
    site: entrySites.find(row => row.site === doc.site)?.name ?? doc.site,
    day: dmy(doc.day),
    createdBy: [text(doc.createdBy), text(doc.createdByRole)].filter(Boolean).join(' · '),
    facts: facts(doc, all).filter(([, value]) => value),
  };
}
