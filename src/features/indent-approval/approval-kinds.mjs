// What is approved through the approver lists: diesel indents and purchase orders. Each kind has its own
// approvers, Telegram bot, pages and wording; the way a request is sent, decided and closed is shared.
import { purchaseOrderPdf, purchaseOrderSheet } from '../entries/purchase-order-pdf.mjs';
import { formatIndentNumber } from '../entries/indent-details.mjs';

const rupees = value => Number.isFinite(Number(value)) ? 'Rs. ' + Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
const dmy = day => String(day ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');
const litres = value => Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-IN') + ' litres' : '';
const caption = lines => lines.filter(Boolean).join('\n').slice(0, 700);

export const indentKind = {
  key: 'indent', tables: 'indent', callback: 'indent', quantity: true,
  noun: 'indent', title: 'Indent', plural: 'indents', label: 'Diesel indent', saveAction: 'Save indent', register: ['/entries/type/E1', 'Diesel indents'],
  tokenName: 'DIESEL_INDENT_BOT_TOKEN', webhookPath: '/telegram/indent-approval', approversPath: '/indent-approvers', approvalsPath: '/indent-approvals',
};

export const orderKind = {
  key: 'order', tables: 'po', callback: 'po', quantity: false,
  noun: 'purchase order', title: 'Purchase order', plural: 'purchase orders', label: 'Purchase order', saveAction: 'Save PO', register: ['/entries/type/E2', 'Purchase orders'],
  tokenName: 'DIESEL_PO_BOT_TOKEN', webhookPath: '/telegram/po-approval', approversPath: '/po-approvers', approvalsPath: '/po-approvals',
  // Approved with OTPs: each approver gets the PO and their own OTP; the person who saved it types them in Diesel.
  otp: true,
  // The caption under the PDF and on the approval page: enough to decide without opening the file.
  summary(doc, sources) {
    const sheet = purchaseOrderSheet(doc, sources), cell = Object.fromEntries(sheet.sections.flatMap(([, rows]) => rows));
    const litres = Number(doc.data?.litres ?? (doc.data?.kl ? doc.data.kl * 1000 : NaN));
    const caption = ['Purchase order ' + sheet.number, 'Location: ' + (cell.Location || '-') + ' · Site: ' + cell.Site, 'Vendor: ' + (cell['Party / Vendor Name'] ?? ''),
      Number.isFinite(litres) && 'Quantity: ' + litres.toLocaleString('en-IN') + ' litres', 'P.O. Amount: Rs. ' + sheet.totals.at(-1)[1],
      doc.createdBy && 'Created by: ' + doc.createdBy].filter(Boolean).join('\n').slice(0, 700);
    return { number: sheet.number, caption, litres: Number.isFinite(litres) && litres > 0 ? litres : null };
  },
  pdf: (doc, sources) => purchaseOrderPdf(doc, sources),
};

// Payment Advice: approved with OTPs from the people on its own list, sent on the PO bot. Approval sends it to Treasury.
export const paymentKind = {
  key: 'payment', tables: 'pay', callback: 'pay', quantity: false, otp: true, shared: true, makerMayNotApprove: true,
  noun: 'payment advice', title: 'Payment advice', plural: 'payment advices', label: 'Payment advice', saveAction: 'Save', register: ['/entries/type/E3', 'Payment advices'],
  tokenName: 'DIESEL_PO_BOT_TOKEN', webhookPath: null, approversPath: '/payment-approvers', approvalsPath: '/payment-approvals',
  summary(doc) {
    const d = doc.data ?? {}, r = doc.result ?? {}, number = formatIndentNumber(doc.number || '');
    const party = r.supplier ?? d.party ?? '', references = Array.isArray(d.references) ? d.references.length : 0;
    const rows = [['Payment advice', number], ['Date', dmy(doc.day)], ['Location', d.location ?? doc.site], ['Party', party],
      ['References', references ? references + ' bill(s) / order(s)' : 'On account'], ['Amount', rupees(r.amount ?? d.amount)], ['TDS', rupees(r.tds ?? 0)],
      ['Net payable', rupees(r.net ?? r.amount)], ['Payment mode', d.mode ?? d.paymentMode ?? ''], ['Saved by', doc.createdBy ?? '']];
    return { number, rows, litres: null, caption: caption(['Payment advice ' + number, 'Party: ' + party, 'Amount: ' + rupees(r.amount ?? d.amount)
      + (r.tds ? ' · TDS ' + rupees(r.tds) : ''), 'Net payable: ' + rupees(r.net ?? r.amount), 'Location: ' + (d.location ?? doc.site), doc.createdBy && 'Saved by: ' + doc.createdBy]) };
  },
};

// GRN / Department inspection: approved with an OTP from any one person on the GRN approver list, on the PO bot.
// Approval posts it: the diesel goes into stock and its purchase voucher is made. Nobody approves their own GRN.
export const grnKind = {
  key: 'grn', tables: 'grn', callback: 'grn', quantity: false, otp: true, shared: true, makerMayNotApprove: true,
  noun: 'GRN', title: 'GRN', plural: 'GRNs', label: 'GRN & Department Inspection', saveAction: 'Submit', register: ['/entries/type/E7', 'GRNs'],
  tokenName: 'DIESEL_PO_BOT_TOKEN', webhookPath: null, approversPath: '/grn-approvers', approvalsPath: '/grn-approvals',
  summary(doc) {
    const d = doc.data ?? {}, r = doc.result ?? {}, number = formatIndentNumber(doc.number || '');
    const received = r.received ?? r.litres ?? d.receivedQty ?? d.litres;
    const rows = [['GRN', number], ['Date', dmy(doc.day)], ['Site', d.location ?? doc.site], ['Supplier', r.supplier ?? d.supplier ?? ''], ['Invoice No', d.invoiceNo ?? d.refDocNo ?? ''],
      ['Vehicle', d.vehicleNo ?? d.vehicle ?? ''], ['Received', litres(received)], ['Value', rupees(r.value ?? r.amount)], ['Saved by', doc.createdBy ?? '']];
    return { number, rows, litres: Number(received) || null, caption: caption(['GRN ' + number, 'Site: ' + (d.location ?? doc.site), 'Supplier: ' + (r.supplier ?? d.supplier ?? ''),
      Number(received) ? 'Received: ' + litres(received) : '', doc.createdBy && 'Saved by: ' + doc.createdBy]) };
  },
};

// Rate Master: a new or changed diesel rate is approved with an OTP from anyone on the Rate approver list, on the PO bot.
// Until it is approved the purchase orders keep the rate approved before it.
export const rateKind = {
  key: 'rate', tables: 'rate', callback: 'rate', quantity: false, otp: true, shared: true, makerMayNotApprove: true,
  noun: 'rate', title: 'Rate Master', plural: 'rates', label: 'Rate Master', saveAction: 'Save', register: ['/?master=diesel-rate-master', 'Rate Master'],
  tokenName: 'DIESEL_PO_BOT_TOKEN', webhookPath: null, approversPath: '/rate-approvers', approvalsPath: '/rate-approvals',
  summary(doc) {
    const v = doc.data ?? {}, value = key => v[key] ?? '';
    const rows = [['Rate', doc.number], ['Location', value('Location')], ['Supplier', value('Supplier')], ['Depot', value('Depot')], ['Effective from', dmy(value('Effective from'))],
      ['Basic rate (Rs./L)', value('Basic rate (₹/Ltr)')], ['VAT %', value('VAT (%)')], ['Landed Rate (Rs./L)', value('Landed Rate (₹/Ltr)')],
      ['Gross landed cost (Rs./L)', value('Gross landed cost (₹/Ltr)')], ['Net landed cost (Rs./L)', value('Net landed cost (₹/Ltr)')], ['Saved by', doc.createdBy ?? '']];
    return { number: doc.number, rows, litres: null, caption: caption(['Rate Master ' + doc.number, (value('Supplier') || '') + ' · ' + (value('Depot') || '') + ' · ' + (value('Location') || ''),
      'From ' + dmy(value('Effective from')) + ' · Landed Rs. ' + value('Landed Rate (₹/Ltr)') + ' /L · Net landed Rs. ' + value('Net landed cost (₹/Ltr)') + ' /L', doc.createdBy && 'Saved by: ' + doc.createdBy]) };
  },
};

// Inter Unit Transfer request: approved with OTPs from the giving site's Inter Unit Transfer approvers, on the PO bot.
// Approval lets the giving site dispatch; dispatch details are still entered in Diesel.
export const transferKind = {
  key: 'transfer', tables: 'iutotp', callback: 'iut', quantity: false, otp: true, shared: true, pages: false,
  noun: 'Inter Unit Transfer request', title: 'Inter Unit Transfer', plural: 'Inter Unit Transfer requests', label: 'Inter Unit Transfer', saveAction: 'Submit',
  register: ['/entries/type/E19', 'Inter Unit Transfers'], tokenName: 'DIESEL_PO_BOT_TOKEN', webhookPath: null, approversPath: '/iut-approvers', approvalsPath: '/iut-approvals',
  summary(doc) {
    const d = doc.data ?? {}, number = formatIndentNumber(doc.number || '');
    const rows = [['Inter Unit Transfer', number], ['Date', dmy(doc.day)], ['Requested by site', d.fromSite ?? ''], ['Diesel from site', d.toSite ?? ''],
      ['Quantity', litres(d.litres)], ['Required by', dmy(d.requiredDate ?? d.requiredBy ?? '')], ['Purpose', d.purpose ?? d.remarks ?? ''], ['Requested by', d.requestedBy ?? doc.createdBy ?? '']];
    return { number, rows, litres: Number(d.litres) || null, caption: caption(['Inter Unit Transfer request ' + number, (d.fromSite ?? '') + ' asks ' + (d.toSite ?? '') + ' for ' + litres(d.litres),
      (d.requestedBy ?? doc.createdBy) && 'Requested by: ' + (d.requestedBy ?? doc.createdBy)]) };
  },
};
