// The figures of a Freight Advice (Debit note and freight bill), worked out the same way on the form and on the server.
// One transporter bill covers many trips (GRNs). For each trip:
//   Pass qty        LEAST of chalan and reached qty, or the chalan qty, or the reached qty (Pass On Qty)
//   Shortage        chalan − reached (never below nil); Tolerance NONE / % of chalan / a quantity is allowed
//   Ded. qty        shortage − tolerance; deducted at the trip's deduction rate, rounded to ₹ 1
//   Billed freight  chalan × rate; Pass freight = pass × rate; Freight ded. = billed − pass
//   GST             on the pass freight under FCM (the transporter charges it); nil under RCM and Nil
//   TDS             on the billed or the pass freight at the TDS rate, to the nearest ₹ 1 per trip
//   Net payable     pass freight + GST − TDS − shortage deduction
export const gstModes = [
  { code: 'FCM18', label: 'FCM @ 18% (transporter charges, ITC)', percent: 18, charged: true },
  { code: 'FCM5', label: 'FCM @ 5% (transporter charges)', percent: 5, charged: true },
  { code: 'RCM5', label: 'RCM @ 5% (Rev. Charge – company pays)', percent: 5, charged: false, reverse: true },
  { code: 'NIL', label: 'Nil / Exempt', percent: 0, charged: false },
];
export const tdsRates = [['2', '2% (Firm / Company)'], ['1', '1% (Individual / HUF)'], ['0', '0% (194C(6) declaration)']];
export const passOnChoices = [['LEAST', 'LEAST (Chalan / Reached)'], ['CHALAN', 'Chalan Qty'], ['REACHED', 'Reached Qty']];
export const rateRules = [['BILL', 'As per Bill'], ['LOWER', 'Lower Rate (Bill vs Contract)']];
export const tdsBases = [['BILLED', 'Billed Freight'], ['PASS', 'Pass Freight']];
export const transTypes = [['INTER', 'GST Inter State'], ['INTRA', 'GST Intra State']];
export const freightTypes = ['FOR (Delivered)', 'To Pay (In House)', 'To Pay (Outsourced)'];
export const supplyNatures = ['Taxable Supplies', 'Exempt Supplies', 'Non-GST'];
export const footerNatures = ['INPUT-SERVICE', 'INELIGIBLE'];
export const toleranceModes = ['NONE', '%', 'Qty'];

const num = value => { const n = Number(String(value ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const money = value => Math.round((value + Number.EPSILON) * 100) / 100;
const qty = value => Math.round((value + Number.EPSILON) * 1000) / 1000;

// The rate a trip is passed at: the bill rate, or under Lower Rate the lower of the bill rate and the contract (PO) rate.
export const tripRate = (trip, rule) => {
  const bill = num(trip.billRate), contract = num(trip.contractRate);
  return rule === 'LOWER' && contract > 0 && bill > contract ? contract : bill;
};

export function freightFigures(trips, options = {}) {
  const mode = gstModes.find(row => row.code === options.gstMode) ?? gstModes[0];
  const tdsPercent = num(options.tdsRate), passOn = options.passOn || 'LEAST', tdsOnBilled = (options.tdsOn || 'BILLED') === 'BILLED';
  // TDS is always to the nearest rupee (section 288B: 50 paise and above go up), per trip.
  const intra = options.transType === 'INTRA';
  const total = { chalan: 0, reached: 0, pass: 0, shortage: 0, dedQty: 0, billed: 0, passAmt: 0, freightDed: 0, gst: 0, gross: 0, tdsOn: 0, tds: 0, shortageDed: 0, net: 0 };
  const rows = (trips ?? []).map(trip => {
    const chalan = num(trip.chalan), reached = num(trip.reached), rate = tripRate(trip, options.rateRule);
    const pass = passOn === 'CHALAN' ? chalan : passOn === 'REACHED' ? reached : Math.min(chalan, reached);
    const shortage = qty(Math.max(0, chalan - reached)), tolerance = num(trip.tolerance);
    const allowed = trip.toleranceMode === '%' ? chalan * tolerance / 100 : trip.toleranceMode === 'Qty' ? tolerance : 0;
    const dedQty = qty(Math.max(0, shortage - allowed));
    const billed = money(chalan * rate), passAmt = money(pass * rate), freightDed = money(billed - passAmt);
    const gst = mode.charged ? money(passAmt * mode.percent / 100) : 0, gross = money(passAmt + gst);
    const tdsOn = tdsOnBilled ? billed : passAmt, worked = tdsOn * tdsPercent / 100;
    const tds = Math.round(worked);
    const shortageDed = Math.round(dedQty * num(trip.dedRate)), net = money(gross - tds - shortageDed);
    const row = { chalan, reached, pass: qty(pass), shortage, dedQty, rate, billed, passAmt, freightDed, gst, gross, tdsOn, tds, shortageDed, net };
    for (const key of Object.keys(total)) total[key] += row[key];
    return row;
  });
  for (const key of Object.keys(total)) total[key] = ['chalan', 'reached', 'pass', 'shortage', 'dedQty'].includes(key) ? qty(total[key]) : money(total[key]);
  // The footer shows GST on the billed and the pass freight, split CGST + SGST within the state and IGST across states.
  const gstBilled = mode.charged ? money(total.billed * mode.percent / 100) : 0;
  const rcm = mode.reverse ? money(total.passAmt * mode.percent / 100) : 0;
  const split = value => intra ? [money(value / 2), money(value - money(value / 2))] : [value];
  return { rows, total, mode, intra, tdsPercent, gstBilled, gstSplit: split(total.gst), gstBilledSplit: split(gstBilled),
    grossBilled: money(total.billed + gstBilled), rcm };
}
