import { entrySites } from './entry-sites.mjs';
import { freightTypeName } from './freight-modes.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { byId } from './catalog.mjs';
import { locations } from './site-locations.mjs';
import { letterheadRows } from './letterhead.mjs';
import { validDate } from './entry-rules.mjs';
import { utils, write } from 'xlsx';
import { indentStatus, formatIndentNumber } from './indent-details.mjs';
import { rupeesInWords } from './assets/purchase-order-totals.js';
import { purchaseOrderFigures, transporterName } from './purchase-order-pdf.mjs';
import { review } from './review-masters.mjs';
import { locationName } from './site-locations.mjs';
import { dmy, isoDay, istDate } from '../date-format/date-format.mjs';

const text = value => typeof value === 'string' ? value.trim().slice(0, 100) : '';
const date = value => validDate(value) ? value : '';

// Indents are listed once saved (Saved, then Approved when sanctioned). A new draft shows only under the Draft filter, but an
// indent that was saved and then opened with Edit stays in the list as Draft, so Edit never makes it look deleted.
// The record lists filter on Draft and Posted; a purchase order also has Awaiting approval. Every state on the way to
// Posted counts as Draft; a replaced, rejected or cancelled record is in neither.
export const simpleStatuses = ['Draft', 'Awaiting approval', 'Posted'];
export function simpleStatus(row) {
  if (row.status === 'Posted') return 'Posted';
  if (['Superseded', 'Rejected', 'Cancelled'].includes(row.status)) return '';
  if (row.type === 'E2' && row.status === 'Awaiting approval') return 'Awaiting approval';
  return 'Draft';
}
export const isRegisterRecord = (row, filters) => row.type!=='E1' || ['Saved','Closed'].includes(indentStatus(row)) || (row.status==='Draft' && (filters?.status==='Draft' || (row.reopened===true && !filters?.status)));
// The three states an indent register filters by.
export const indentState = row => row.status==='Draft'?'Draft':row.status==='Posted'?'Approved':'Saved';
// The Status filter of the Diesel indent register: Draft (made, not approved yet), Open (approved, no purchase order made
// or started from it), Close (a purchase order is made from it, or the indent was closed by hand).
export const indentStages = ['Draft', 'Open', 'Close'];
const deadOrder = status => ['Superseded', 'Rejected', 'Cancelled'].includes(status);
export function indentStage(row, sources) {
  if (row.status !== 'Posted') return 'Draft';
  if (row.closed) return 'Close';
  return (sources ?? []).some(order => order.type === 'E2' && order.data?.indent === row.id && !deadOrder(order.status)) ? 'Close' : 'Open';
}

// "Waiting" gathers everything that waits on someone: an indent saved for sanction, an entry awaiting approval, a
// payment awaiting Treasury.
export const waiting = 'Waiting', waitingStates = ['Awaiting approval', 'Saved', 'Awaiting Treasury', 'Awaiting payment', 'Requested', 'Pending posting'];

// A register may be narrowed to one location: the regional office its site sits under, or the location an entry names.
export const locationFilter = value => locations.some(location => location.name === value) ? value : '';
export const recordLocation = row => (typeof row.data?.location === 'string' && locationFilter(row.data.location)) || locationName(row.site);

// Or to one site: the Location list also offers every site under each location.
export const siteFilter = value => { const found = typeof value === 'string' && value ? entrySites.find(row => row.name === value || canonicalSite(row.name) === canonicalSite(value)) : null; return found && !locationFilter(value) ? found.name : ''; };
export const sameSite = (site, name) => site === name || canonicalSite(site) === canonicalSite(name) || entrySites.some(row => row.site === site && row.name === name);

export function registerFilters(query) {
  // Location may be ticked several times: each ticked location and site, kept comma-separated.
  const picks = [].concat(query.location ?? []).flatMap(value => String(value).split(',')).map(value => value.trim()).filter(Boolean);
  return { q: text(query.q), status: text(query.status), location: [...new Set(picks.map(locationFilter).filter(Boolean))].join(','), site: [...new Set(picks.map(siteFilter).filter(Boolean))].join(','), from: date(query.from), to: date(query.to),
    truck: text(query.truck), vehicle: text(query.vehicle) };
}

const searchWords = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function traceEntries(rows) {
  const documents = new Map(rows.map(row => [row.id, row]));
  return row => {
    const gate = documents.get(row.data.gate) ?? documents.get(documents.get(row.data.grn)?.data.gate);
    return { truck: row.data.truck ?? gate?.data.truck, vehicle: row.data.vehicle };
  };
}

import '../theme/assets/smart-search.js';
const smart = globalThis.dieselSmart;

// The filters a person may type into a register's search, and the words left to search for.
export function searchFilters(query) {
  let site = '', status = '', above = null, below = null;
  const rest = String(query ?? '').replace(/\b(site|location|status):\s*("[^"]*"|\S+)/gi, (_, key, value) => {
    const text = value.replace(/^"|"$/g, '');
    if (/status/i.test(key)) status = text; else site = text;
    return ' ';
  }).replace(/(^|\s)([<>])\s*([\d,]+(?:\.\d+)?)(?=\s|$)/g, (_, space, sign, figure) => {
    const value = Number(figure.replace(/,/g, ''));
    if (sign === '>') above = value; else below = value;
    return ' ';
  }).replace(/\s+/g, ' ').trim();
  return { rest, site, status, above, below };
}
const isIndent = row => row.type === 'E1';

export function filterRegister(rows, type, filters, sources=rows) {
  // Search finds an entry by any word of its number, party, transporter, vehicle or other typed detail, and by the
  // numbers of the entries it is made from. Every word typed must be found; spaces and punctuation do not matter.
  const trace = traceEntries(sources), terms = searchWords(filters.q).split(' ').filter(Boolean);
  const numbers = new Map(sources.map(row => [row.id, row.number ? formatIndentNumber(row.number) : '']));
  // Newest first: the latest posting date at the top, then the one made last that day.
  const newest = (a, b) => String(b.day ?? '').localeCompare(String(a.day ?? '')) || String(b.created ?? '').localeCompare(String(a.created ?? ''))
    || String(b.number ?? '').localeCompare(String(a.number ?? ''));
  return rows.filter(row => {
    if (!isRegisterRecord(row, filters)) return false;
    if ((type && row.type !== type) || (filters.status && (row.type!=='E1'&&simpleStatuses.includes(filters.status) ? simpleStatus(row)!==filters.status : filters.status===waiting ? !waitingStates.includes(row.status) : (row.type==='E1'&&indentStages.includes(filters.status)?indentStage(row,sources):row.type==='E1'&&['Saved','Approved'].includes(filters.status)?indentState(row):filters.status==='Saved'?indentStatus(row):row.status) !== filters.status))
      || (filters.from && row.day < filters.from) || (filters.to && row.day > filters.to)) return false;
    if (filters.location || filters.site) {
      const locations = filters.location ? filters.location.split(',') : [], sites = filters.site ? filters.site.split(',') : [];
      if (!locations.includes(recordLocation(row)) && !sites.some(site => sameSite(row.site, site))) return false;
    }
    const { truck, vehicle } = trace(row);
    if ((filters.truck && filters.truck.toLowerCase() !== truck?.toLowerCase())
      || (filters.vehicle && filters.vehicle.toLowerCase() !== vehicle?.toLowerCase())) return false;
    if (!terms.length) return true;
    // Filters typed into the search: site:majri, status:approved, >30000 or <5000 (the entry's litres, else its amount).
    const { rest, site, status, above, below } = searchFilters(filters.q);
    if (site && !smart.match([row.site, recordLocation(row)].join(' '), site)) return false;
    if (status && !smart.match([row.status, row.approval?.label, isIndent(row) ? indentStatus(row) : ''].join(' '), status)) return false;
    if (above !== null || below !== null) {
      const figure = Number(row.result?.litres ?? row.result?.accepted ?? row.data?.litres ?? row.data?.quantity ?? row.result?.pbAmount ?? row.result?.value ?? row.data?.amount ?? NaN);
      if (!Number.isFinite(figure) || (above !== null && !(figure > above)) || (below !== null && !(figure < below))) return false;
    }
    if (!rest) return true;
    // Every column's words are searched: the typed details, the worked-out figures, numbers, site, status and dates.
    const typed = Object.values(row.data).filter(value => (typeof value === 'string' && value.length < 200) || typeof value === 'number');
    const worked = Object.values(row.result ?? {}).filter(value => (typeof value === 'string' && value.length < 200) || typeof value === 'number');
    const found = [row.number, row.number ? formatIndentNumber(row.number) : '', ...(row.legacyNumbers ?? []), row.type, byId[row.type].name, truck, vehicle, row.site, row.status, row.createdBy,
      ...typed, ...typed.map(value => numbers.get(value) ?? ''), ...worked].join(' ');
    // Smart search (theme/assets/smart-search.js): punctuation, word order, a spelling slip and the date's spelling do not matter.
    return smart.match(found + ' ' + row.day + ' ' + String(row.day ?? '').split('-').reverse().join('-'), rest);
  }).toSorted(newest);
}

export function entryCsv(rows) {
  const cell = value => '"' + String(value ?? '').replace(/^([\s]*[=+@\-]|[\t\r\n])/, "'$1").replaceAll('"', '""') + '"';
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

// The time an entry was first saved, as two cells: 27-Nov-2026 and 04:40 PM, in IST.
const registerFormats = new Map();
const registerFormat = options => { const key = JSON.stringify(options); if (!registerFormats.has(key)) registerFormats.set(key, new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options })); return registerFormats.get(key); };
const istPart = (stamp, options) => stamp ? registerFormat(options).format(new Date(stamp)) : '';
export const createdCells = row => [istDate(row.created),
  istPart(row.created, { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase(), row.createdBy ?? ''];

// One form field as a cell: a linked document by its number, attachments by name, a table of rows as readable text.
function fieldCell(field, value, numberOf, paymentReferenceNumber = numberOf) {
  if (value === undefined || value === null || value === '') return '';
  if (field.type === 'link') return numberOf(value) || '';
  if (field.type === 'file' || field.type === 'photo') return Array.isArray(value) ? value.map(file => file?.name ?? '').filter(Boolean).join(', ') : '';
  if (field.type === 'rows') {
    let rows = value;
    if (typeof rows === 'string') { try { rows = JSON.parse(rows); } catch { return rows; } }
    if (!Array.isArray(rows)) return '';
    const label = key => field.columns?.find(column => column.key === key)?.label ?? key;
    return rows.map((row, index) => (index + 1) + ') ' + Object.entries(row).filter(([, cell]) => cell !== '' && cell !== undefined && cell !== null)
      .map(([key, cell]) => label(key) + ': ' + (field.key==='references'&&key==='reference'?paymentReferenceNumber(cell)||cell:cell)).join(', ')).join(' | ');
  }
  return typeof value === 'object' ? '' : isoDay(value) ? dmy(value) : value;
}

// A download holds what was entered on the form and when the entry was made, and nothing worked out afterwards:
// no calculated results, approvals or site stock. Status stays, so a draft is not mistaken for a posted entry.
// - entries of one kind: one column for each field of that form;
// - a mix of kinds: the form's details together in one readable column.
export function entryExportRows(rows, sources = rows) {
  const numberOf = id => formatIndentNumber(sources.find(row => row.id === id)?.number ?? '');
  const referenceNumber = id => {const source=sources.find(row=>row.id===id);return source?.type==='E8'?source.data.bill||numberOf(id):numberOf(id);};
  const hasLegacy = rows.some(row => row.legacyNumbers?.length);
  const priorNumbers = row => hasLegacy ? [(row.legacyNumbers ?? []).join(' | ')] : [];
  const kinds = new Set(rows.map(row => row.type));
  if (kinds.size === 1) {
    const fields = byId[rows[0].type].fields;
    // The indent form also shows the sanction quantity its approver filled in.
    const extra = rows[0].type === 'E1' ? [['Sanction quantity', row => row.result?.sanctioned ?? '']] : rows[0].type === 'E3' ? [
      ['Party',row=>row.result?.supplier],['Gross payment (₹)',row=>row.result?.amount],['TDS retained (₹)',row=>row.result?.tds],['Net bank payment (₹)',row=>row.result?.net],
      ['UTR / bank reference',row=>row.result?.utr],['Payment date',row=>row.result?.paymentDate],['Payment mode',row=>row.result?.paymentMode],
      ['Paying bank',row=>row.result?.paymentBank],['Confirmed by',row=>row.result?.confirmedBy],['Payment evidence',row=>(row.data?.utrEvidence??[]).map(file=>file.name).join(', ')]] : [];
    return [['Document', ...(hasLegacy?['Previous document number']:[]), 'Posting Date', 'Status', 'Site', ...fields.map(field => field.label), ...extra.map(([label]) => label), 'Creation Date', 'Creation Time', 'Created By'],
      ...rows.map(row => [formatIndentNumber(row.number), ...priorNumbers(row), dmy(row.day), row.closed ? 'Closed' : row.status, row.site, ...fields.map(field => fieldCell(field, row.data?.[field.key], numberOf, referenceNumber)),
        ...extra.map(([, value]) => value(row)), ...createdCells(row)])];
  }
  return [['Document', ...(hasLegacy?['Previous document number']:[]), 'Entry', 'Site', 'Posting Date', 'Status', 'Details', 'Creation Date', 'Creation Time', 'Created By'],
    ...rows.map(row => [formatIndentNumber(row.number), ...priorNumbers(row), byId[row.type].name, row.site, dmy(row.day), row.closed ? 'Closed' : row.status,
      byId[row.type].fields.map(field => [field.label, fieldCell(field, row.data?.[field.key], numberOf, referenceNumber)]).filter(([, cell]) => cell !== '').map(([label, cell]) => label + ': ' + cell).join('; '),
      ...createdCells(row)])];
}

// A purchase order download has one column for every field on the form, its totals and its record information.
const ist = (value, options) => value ? registerFormat(options).format(new Date(value)) : '';
export function purchaseOrderExportRows(rows, sources = rows) {
  const numberOf = id => formatIndentNumber(sources.find(row => row.id === id)?.number ?? '');
  const hasLegacy = rows.some(row => row.legacyNumbers?.length);
  // The columns follow the purchase order form. Each rate component of the breakup has its own column, in ₹ per litre;
  // an order saved with footer heads (excise, VAT, round off) shows them there too.
  const figures = rows.map(row => purchaseOrderFigures(row));
  const components = [...new Set(figures.flatMap(figure => figure.breakup.slice(0, -1).map(part => part.label)))];
  const head = ['PO No.', ...(hasLegacy?['Previous PO No.']:[]), 'PO Posting Date', 'Status', 'Location', 'Site', 'Expected Delivery Date', 'Undersigned (Employee)', 'Indent No.', 'Lifting Location', 'Party / Vendor Name',
    'Transaction Type', 'Supply Nature', 'PO Type', 'Material', 'Diesel Qty (L)', 'Landed Rate', 'P.O. Amount', 'PO Amount in Words',
    ...components.map(label => label + ' (₹/L)'), 'Freight Type', 'Transporter Name', 'Vehicle No.', 'Freight Rate (₹/L)', 'Landing on Gross', 'Tolerance (%)', 'Shortage Deduction From', 'Shortage Deduction Method',
    'Freight Deduction Rate', 'Creation Date', 'Creation Time', 'Created By'];
  return [head, ...rows.map((row, index) => {
    const d = row.data ?? {}, figure = figures[index], rates = new Map(figure.breakup.slice(0, -1).map(part => [part.label, part.rate]));
    return [formatIndentNumber(row.number), ...(hasLegacy?[(row.legacyNumbers??[]).join(' | ')]:[]), dmy(row.day), row.status, locationName(row.site), row.site, dmy(d.deliveryDate), d.undersigned, numberOf(d.indent), d.depot, d.supplier,
      d.transactionType, d.supplyNature, d.type, review.item, figure.litres || '', figure.landed || '', figure.total, rupeesInWords(figure.total),
      ...components.map(label => rates.get(label) ?? ''), freightTypeName(d), transporterName(d), d.vehicleNo ?? '', d.freightRate, d.loadingOnGross, d.tolerance, d.shortageFrom, d.shortageMethod,
      d.freightDeductionRate,
      istDate(row.created), ist(row.created, { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase(), row.createdBy ?? ''];
  })];
}
// A register filtered to purchase orders downloads in that fuller layout.
export const purchaseOrdersOnly = rows => rows.length > 0 && rows.every(row => row.type === 'E2');

// CSV and Excel carry the same columns.
export const entryCsvRows = entryExportRows;

export function entryExcel(rows) {
  const workbook = utils.book_new();
  // The company letterhead tops the sheet; the column headings follow a blank row.
  const top = letterheadRows(), across = Math.max(1, ...rows.map(row => row.length)) - 1;
  const sheet = utils.aoa_to_sheet([...top, ...rows.map(row => row.map(value => String(value ?? '').slice(0,32767)))]);
  sheet['!merges'] = top.slice(0, -1).map((_, r) => ({ s: { r, c: 0 }, e: { r, c: across } }));
  utils.book_append_sheet(workbook,sheet,'Diesel Entries');
  return write(workbook,{bookType:'xlsx',type:'buffer',compression:true});
}
