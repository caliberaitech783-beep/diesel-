// Freight Advice (the Debit note and freight bill entry): one transporter bill for many trips, each trip a posted GRN
// carried by that transporter. The trips come from the GRNs and their purchase orders; the figures are worked out by
// freight-advice-figures.js. Passing posts the advice, a freight Journal voucher and, for a shortage, a debit note.
import { requireValue as check, businessDay } from './entry-rules.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { locationName } from './site-locations.mjs';
import { accountVendor } from './account-vendors.mjs';
import { inHouseTransporter } from './freight-modes.mjs';
import { grirFreightAccount } from './grn-voucher.mjs';
import { tdsAccount, priceDifferenceAccount } from './bill-vouchers.mjs';
import { storeSite } from './branch-vouchers.mjs';
import { voucherAccounts } from './voucher.mjs';
import { paymentActor, paymentSites } from '../payment-advice/payment-sites.mjs';
import { freightFigures, gstModes, tdsRates, passOnChoices, rateRules, tdsBases, transTypes, toleranceModes } from './assets/freight-advice-figures.js';

const open = row => !['Draft', 'Returned', 'Superseded'].includes(row.status);
const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const shown = day => String(day ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const financialYear = day => Number(String(day).slice(0, 4)) - Number(String(day).slice(5, 7) < '04');
const rowsOf = value => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) { try { const rows = JSON.parse(value); return Array.isArray(rows) ? rows : []; } catch { return []; } }
  return [];
};

// A Freight Advice is one made on the Freight Advice form (it has a location and trips); older debit notes have one GRN.
export const isFreightAdvice = doc => doc?.data?.location !== undefined || doc?.data?.trips !== undefined;

// The GRNs a freight advice holds, other than the one being worked on.
const billedGrns = (rows, recordId) => new Set(rows.filter(row => row.type === 'E9' && row.id !== recordId && open(row))
  .flatMap(row => [row.data?.grn, ...rowsOf(row.data?.trips).map(trip => trip.grn)]).filter(Boolean));

// What a trip takes from its GRN and the GRN's purchase order.
export function grnTrip(grn, rows) {
  const d = grn.data ?? {}, g = grn.result ?? {};
  const order = rows.find(row => row.id === d.po && row.type === 'E2');
  const materials = rowsOf(d.materials);
  const chalan = Number(g.invoiceLitres ?? materials.reduce((sum, row) => sum + (Number(row.invoiceQty) || 0), 0)) || 0;
  const reached = Number(g.received ?? materials.reduce((sum, row) => sum + (Number(row.receivedQty) || 0), 0)) || 0;
  // Contract rate (₹/L): the freight rate on the purchase order, else the one on the GRN.
  const contractRate = [order?.data?.freightRate, d.freightRate, g.freight ? g.freight / 1000 : 0].map(Number).find(rate => rate > 0) || 0;
  // A shortage is deducted at the order's shortage rate, else at the diesel rate of the GRN (both kept per KL).
  const perKl = Number(order?.result?.shortageRate ?? g.shortageRate ?? g.rate ?? 0);
  return { grn: grn.id, grnNo: formatIndentNumber(grn.number || ''), lrNo: String(d.lrNo ?? ''), lrDate: d.lrDate ?? '', vehicle: String(g.vehicle ?? d.vehicleNo ?? ''),
    chalan, reached, reachedDate: d.receiveDate ?? grn.day, day: grn.day, transporter: String(d.transporter ?? ''),
    freightType: String(d.freightType ?? ''), contractRate, billRate: contractRate, dedRate: Math.round(perKl / 1000 * 1e4) / 1e4 || 0, unit: 'LITRE' };
}

// The posted GRNs of the site with a transporter, freight to pay or a shortage, and no freight advice yet.
export function freightTrips(rows, site, recordId) {
  const billed = billedGrns(rows, recordId);
  return rows.filter(row => row.type === 'E7' && row.site === site && row.status === 'Posted' && !billed.has(row.id) && row.data?.transporter)
    .map(row => grnTrip(row, rows)).filter(trip => trip.contractRate > 0 || trip.chalan > trip.reached)
    .sort((a, b) => String(a.reachedDate).localeCompare(String(b.reachedDate)) || a.grnNo.localeCompare(b.grnNo));
}

// The pending trips of every site this person may pass freight bills for, each with its site and location.
export function freightAdviceChoices(actor, recordsOf, { recordId } = {}) {
  return paymentSites(actor).flatMap(place => freightTrips(recordsOf(place.site), place.site, recordId)
    .map(trip => ({ ...trip, site: place.site, siteName: place.name, location: locationName(place.site) || place.name })));
}

// The site an advice is filed under: the site of its trips' GRNs, worked as Accounts there. Without trips yet, the
// first site of the chosen location. A saved advice keeps its site.
export function freightAdviceWriter(actor, { location, trips, siteOf, savedSite, sites }) {
  const grnSites = [...new Set(rowsOf(trips).map(trip => siteOf(trip.grn)).filter(Boolean))];
  if (grnSites.length > 1) throw Error('The trips are of ' + grnSites.join(' and ') + '. One freight advice holds the trips of one site. Make one advice for each site.');
  const site = grnSites[0] ?? savedSite ?? sites.find(row => locationName(row.site) === location)?.site;
  if (!site) throw Error('You may not pass freight bills at ' + (location || 'that location') + '. Choose another location, or ask for the Accounts Executive role there.');
  if (savedSite && savedSite !== site) throw Error('A saved freight advice keeps the site it was saved under (' + savedSite + '). Start a new advice for trips of ' + site + '.');
  const writer = paymentActor(actor, site);
  if (!writer) throw Error('You may not pass freight bills at ' + site + '. Ask for the Accounts Executive role there.');
  return writer;
}

const codes = list => list.map(item => Array.isArray(item) ? item[0] : item.code);

export function freightAdvicePass(d, c) {
  const site = c.doc.site, location = locationName(site) || site;
  const trips = rowsOf(d.trips);
  check(d.location, 'Choose the location of the freight bill.');
  check(!trips.length || d.location === location, 'The trips are of ' + location + ', not ' + d.location + '. Choose ' + location + ' as the location, or Get Record again.');
  check(d.party, 'Choose the transporter the freight bill is from.');
  check(d.bill, 'Enter the party bill number of the freight bill.');
  check(d.billDate, 'Choose the bill date of the freight bill.');
  check(d.billDate <= c.doc.day, 'The bill is dated ' + shown(d.billDate) + ', after the posting date ' + shown(c.doc.day) + '. Choose a posting date on or after the bill date.');
  check(!d.fromDate || !d.toDate || d.fromDate <= d.toDate, 'The From Date ' + shown(d.fromDate) + ' is after the To Date ' + shown(d.toDate) + '. Choose a From Date on or before the To Date.');
  check(c.doc.day <= businessDay(), 'The posting date ' + shown(c.doc.day) + ' is in the future. Choose today or an earlier date.');
  for (const [key, list, label] of [['gstMode', gstModes, 'GST on Freight'], ['tdsRate', tdsRates, 'TDS Rate'], ['passOn', passOnChoices, 'Pass On Qty'], ['rateRule', rateRules, 'Rate Rule'], ['tdsOn', tdsBases, 'TDS Calculated On'], ['transType', transTypes, 'Trans. Type']])
    check(codes(list).includes(String(d[key])), 'Choose a listed ' + label + '.');
  check(trips.length, 'Add at least one trip. Press Get Record to load the pending GRNs of ' + d.party + '.');
  // Every trip is a posted GRN of this site carried by this transporter, once on this advice and on no other.
  const billed = billedGrns(c.all, c.doc.id), seen = new Set();
  const checked = trips.map((trip, index) => {
    const n = 'Trip ' + (index + 1), grn = c.all.find(row => row.id === trip.grn && row.type === 'E7');
    check(grn, n + ': the GRN was not found. Remove the trip and press Get Record again.');
    const which = 'the GRN ' + formatIndentNumber(grn.number || '');
    check(grn.site === site && grn.status === 'Posted', n + ': ' + which + ' is not a posted GRN of ' + location + '. Remove the trip.');
    check(grn.day <= c.doc.day, n + ': ' + which + ' is dated ' + shown(grn.day) + ', after the posting date. Choose a later posting date.');
    check(same(grn.data?.transporter, d.party), n + ': ' + which + ' was carried by ' + (grn.data?.transporter || 'no transporter') + ', not ' + d.party + '. Remove the trip.');
    check(!seen.has(grn.id), n + ': ' + which + ' is on this advice twice. Remove one of them.'); seen.add(grn.id);
    check(!billed.has(grn.id), n + ': ' + which + ' is already on another freight advice. Remove the trip.');
    check(toleranceModes.includes(trip.toleranceMode ?? 'NONE'), n + ': choose a listed tolerance.');
    for (const key of ['billRate', 'tolerance', 'dedRate']) check(Number.isFinite(Number(trip[key] ?? 0)) && Number(trip[key] ?? 0) >= 0, n + ': the ' + ({ billRate: 'rate', tolerance: 'tolerance', dedRate: 'deduction rate' })[key] + ' cannot be negative.');
    // Quantities, contract rate and dates come from the GRN itself, whatever the form sent.
    const from = grnTrip(grn, c.all);
    return { ...from, billRate: Number(trip.billRate) || 0, toleranceMode: trip.toleranceMode || 'NONE', tolerance: Number(trip.tolerance) || 0,
      dedRate: Number(trip.dedRate ?? from.dedRate) || 0, unit: trip.unit || 'LITRE' };
  });
  // A transporter's bill number is passed once in a financial year.
  const sameBill = c.all.find(row => row.type === 'E9' && row.id !== c.doc.id && open(row) && same(row.data?.party ?? row.result?.party, d.party)
    && same(row.data?.bill, d.bill) && row.data?.billDate && financialYear(row.data.billDate) === financialYear(d.billDate));
  check(!sameBill, 'Bill ' + d.bill + ' of ' + d.party + ' is already passed in this financial year as ' + formatIndentNumber(sameBill?.number || '') + '.');
  const f = freightFigures(checked, d);
  check(f.total.net >= 0, 'The TDS and shortage deduction (₹ ' + money(f.total.tds + f.total.shortageDed) + ') are more than the gross freight (₹ ' + f.total.gross + '). Check the rates and tolerances.');
  const vendor = accountVendor(d.party);
  // A purchase order may name a transporter typed by hand. His bill is money owed to him, so he needs an account first.
  check(vendor || [inHouseTransporter.code, inHouseTransporter.name].includes(d.party), d.party + ' is not in the Account Master, so this bill cannot be passed to an account. Add the account with exactly this name and Vendor Type TRANSPORTER, then pass the bill.');
  return { party: d.party, pan: vendor?.pan ?? '', location, trips: checked.map((trip, index) => ({ ...trip, ...f.rows[index] })),
    chalanQty: f.total.chalan, reachedQty: f.total.reached, passQty: f.total.pass, shortageQty: f.total.dedQty,
    billed: f.total.billed, freight: f.total.passAmt, freightDed: f.total.freightDed, gst: f.total.gst, gstMode: f.mode.code, reverseCharge: Boolean(f.mode.reverse),
    gross: f.total.gross, tdsOn: f.total.tdsOn, tds: f.total.tds, tdsPercent: f.tdsPercent, debit: f.total.shortageDed, rcm: f.rcm,
    net: f.total.net, amount: f.total.net, approvals: [] };
}

// An Account Master account whose name matches, or the name the ERP uses for it.
const accountLike = (pattern, fallback, accounts) => accounts.find(row => pattern.test(row.name))?.name ?? fallback;

// The voucher of a passed Freight Advice (the Transport entry booking), posted by Pulse on its posting date at its site,
// as in LOGIC_FOR_DIESEL: one Journal voucher holding the transporter's full bill and each deduction on its own line.
//   GR/IR ACCOUNT FREIGHT  Dr  pass freight (received qty × rate)
//   Transporter            Cr  billed freight (chalan qty × rate) + GST on it          — the transporter's final bill
//   INPUT GST              Dr  GST on the pass freight (FCM only; CGST + SGST within the state, else IGST)
//   Transporter            Dr  GST on the short quantity (GST on billed − GST on pass)
//   TDS 194C payable       Cr  TDS, to the nearest rupee
//   Transporter            Dr  TDS
//   Transporter            Dr  freight on the short quantity (billed − pass freight)
//   Transporter            Dr  material shortage recovered (deducted qty × deduction rate)
//   PRICE DIFFERENCE A/C   Cr  the same, reversing the Price Difference the Purchase Bill debited
// The transporter's ledger then holds the net payable. Older advices keep their freight voucher and debit note.
export function freightAdviceVouchers(advice, accounts = voucherAccounts()) {
  const d = advice.data ?? {}, r = advice.result ?? {}, party = d.party ?? r.party;
  if (!party) return { missing: 'the advice has no transporter' };
  const site = storeSite(advice.site), location = r.location ?? advice.site, day = advice.day, number = formatIndentNumber(advice.number || '');
  const made = (data, lines) => {
    const total = money(lines.filter(row => row.side === 'Dr').reduce((sum, row) => sum + row.amount, 0));
    return { site, day, data: { location, voucherType: 'Journal', ...data, lines, freightAdvice: advice.id }, result: { voucherType: 'Journal', location, lines, total, freightAdvice: advice.id, approvals: [] } };
  };
  const freight = money(r.freight), gst = money(r.gst ?? 0), tds = money(r.tds ?? 0), debit = money(r.debit ?? 0);
  const billed = money(r.billed ?? r.freight), mode = gstModes.find(row => row.code === r.gstMode), gstBilled = mode?.charged ? money(billed * mode.percent / 100) : gst;
  const shortFreight = money(Math.max(0, billed - freight)), shortGst = money(Math.max(0, gstBilled - gst));
  if (!(freight > 0) && !(debit > 0)) return { missing: 'the advice has no freight and no shortage deduction' };
  const intra = d.transType === 'INTRA', half = money(gst / 2);
  const gstLines = !(gst > 0) ? [] : intra
    ? [{ side: 'Dr', account: accountLike(/INPUT.*CGST|CGST.*INPUT/i, 'INPUT CGST', accounts), amount: half }, { side: 'Dr', account: accountLike(/INPUT.*SGST|SGST.*INPUT/i, 'INPUT SGST', accounts), amount: money(gst - half) }]
    : [{ side: 'Dr', account: accountLike(/INPUT.*IGST|IGST.*INPUT/i, 'INPUT IGST', accounts), amount: gst }];
  const line = (side, account, amount) => amount > 0 ? [{ side, account, amount: money(amount) }] : [];
  const lines = [...line('Dr', grirFreightAccount, freight), ...line('Cr', party, billed + gstBilled), ...gstLines, ...line('Dr', party, shortGst),
    ...line('Cr', tdsAccount('194C', accounts), tds), ...line('Dr', party, tds), ...line('Dr', party, shortFreight),
    ...line('Dr', party, debit), ...line('Cr', priceDifferenceAccount, debit)];
  const narration = 'Being amount credited towards Freight. Party bill no. ' + d.bill + ' party bill date ' + shown(d.billDate) + ' total quantity '
    + Number(r.passQty ?? 0).toLocaleString('en-IN') + (d.fromDate && d.toDate ? ' from ' + shown(d.fromDate) + ' to ' + shown(d.toDate) : '')
    + (debit > 0 ? ' · shortage of ' + Number(r.shortageQty ?? 0).toLocaleString('en-IN') + ' L recovered ₹ ' + debit.toLocaleString('en-IN', { minimumFractionDigits: 2 }) : '') + ' · Freight Advice ' + number;
  return { freight: made({ autoRef: number, narration }, lines) };
}
