// Picks the Rate Master record a purchase order takes its rates from. Shared by the form and the server.
// A record fits when its supplier is the order's vendor, its location is the order's location (or it names none)
// and the PO date falls within its effective dates. When a vendor has several depots, the lifting location chooses.
const same = (first, second) => String(first ?? '').trim().toLowerCase() === String(second ?? '').trim().toLowerCase();
const within = (text, part) => Boolean(String(part ?? '').trim()) && String(text ?? '').trim().toLowerCase().includes(String(part).trim().toLowerCase());

export function pickRate(rates, { supplier, location, depot, day }) {
  if (!supplier) return { rate: null, reason: '' };
  const ofVendor = (rates ?? []).filter(rate => same(rate.supplier, supplier));
  if (!ofVendor.length) return { rate: null, reason: 'No rate in the Rate Master for this vendor. Enter the rates by hand.' };
  const here = ofVendor.filter(rate => !rate.location || !location || same(rate.location, location));
  if (!here.length) return { rate: null, reason: 'No rate in the Rate Master for this vendor at ' + location + '. Enter the rates by hand.' };
  const dated = here.filter(rate => (!rate.from || !day || rate.from <= day) && (!rate.to || !day || day <= rate.to));
  if (!dated.length) return { rate: null, reason: 'The Rate Master has no rate for this vendor valid on the PO date. Enter the rates by hand.' };
  const depots = [...new Set(dated.map(rate => String(rate.depot ?? '').trim()))];
  let chosen = dated;
  if (depots.length > 1) {
    chosen = dated.filter(rate => same(rate.depot, depot) || within(depot, rate.depot));
    if (!chosen.length) return { rate: null, depots, reason: 'This vendor has rates for ' + depots.join(' and ') + '. Enter one of them as the Lifting Location to bring in its rates.' };
  }
  // The latest rate in force wins.
  return { rate: [...chosen].sort((first, second) => String(second.from ?? '').localeCompare(String(first.from ?? '')))[0], reason: '' };
}

// What the order takes from the record: its Landed Rate (also the rate a Fixed shortage is deducted at) and its freight rate.
export function ratesFor(rate) {
  if (!rate) return null;
  const number = value => value === undefined || value === null || value === '' || !Number.isFinite(Number(value)) ? undefined : Number(value);
  return { netRate: number(rate.diesel), freightRate: number(rate.freight), freightDeductionRate: number(rate.diesel), landedRate: number(rate.diesel) };
}

// A vendor's lifting locations: its active depots in the Depot Master. A vendor with none there falls back to the
// depots its Rate Master records name, so an order can still be raised while the Depot Master is being filled.
export function liftingLocations(depots, rates, order) {
  const listed = [...new Set((depots ?? []).filter(row => same(row.supplier, order.supplier)).map(row => String(row.depot ?? '').trim()).filter(Boolean))];
  return listed.length ? listed : depotsFor(rates, order);
}

// The depots the Rate Master holds for a vendor at a location on a date: the lifting locations an order may choose.
export function depotsFor(rates, { supplier, location, day }) {
  if (!supplier) return [];
  return [...new Set((rates ?? []).filter(rate => same(rate.supplier, supplier) && (!rate.location || !location || same(rate.location, location))
    && (!rate.from || !day || rate.from <= day) && (!rate.to || !day || day <= rate.to)).map(rate => String(rate.depot ?? '').trim()).filter(Boolean))];
}

// How the Landed Rate is built up, as rows of a label and a rate per litre. A row marked `less` is taken off.
// With no Rate Master record there are no components, only the rate that was typed.
export function rateBreakup(rate, landedRate) {
  const number = value => value === undefined || value === null || value === '' || !Number.isFinite(Number(value)) ? 0 : Number(value);
  if (!rate) return number(landedRate) > 0 ? [{ label: 'Landed Rate', rate: number(landedRate) }] : [];
  return [{ label: 'Basic rate', rate: number(rate.basic) }, { label: 'Less: Discount on Basic price', rate: number(rate.discount) },
    { label: 'Excise duty', rate: number(rate.excise) }, { label: 'Additional Excise duty', rate: number(rate.additionalExcise) },
    { label: 'Special Additional Excise duty', rate: number(rate.specialExcise) }, { label: 'AID', rate: number(rate.aid) },
    { label: 'VAT', rate: number(rate.cst) }, { label: 'Landed Rate', rate: number(rate.diesel) }];
}
// Each row with its amount for the order's quantity. The last row is the Landed Rate and the P.O. Amount.
// A draft keeps its rows as the text the form sent; a saved order keeps them as a list.
// A row saved as CST is the VAT row: CST is called VAT, in old orders too.
const asVat = rows => rows.map(row => row?.label === 'CST' ? { ...row, label: 'VAT' } : row);
export function breakupOf(saved) {
  if (Array.isArray(saved)) return asVat(saved);
  try { const rows = JSON.parse(saved || '[]'); return Array.isArray(rows) ? asVat(rows) : []; } catch { return []; }
}
export function breakupAmounts(rows, litres, total) {
  const paise = value => Math.round((value + Number.EPSILON) * 100) / 100, quantity = Number(litres) || 0;
  return breakupOf(rows).map((row, index, all) => ({ ...row, total: index === all.length - 1, percent: vatPercent(all, index),
    amount: index === all.length - 1 && Number(total) > 0 ? Number(total) : paise(quantity * Number(row.rate || 0)) }));
}
// The VAT row's rate in percent: its ₹ per litre over the value it is charged on (every row above it, a "Less:" row taken off), to 2 decimals.
export function vatPercent(rows, index) {
  if (!/^vat$/i.test(rows[index]?.label ?? '')) return undefined;
  const base = rows.slice(0, index).reduce((sum, row) => sum + (/^less/i.test(row.label ?? '') ? -1 : 1) * (Number(row.rate) || 0), 0);
  return base > 0 ? Math.round(Number(rows[index].rate) / base * 10000) / 100 : undefined;
}
// A percent as the breakup shows it: 14.9%, or blank.
export const percentText = value => value === undefined ? '' : Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + '%';

// The Tax Master (TDS) rate for a vendor's nature of payment and payee category, or undefined when it holds none.
export const tdsRateFor = (rows, party) => tdsRowFor(rows, party)?.rate;
// The Tax Master (TDS) record itself, so a form can show which one a party takes.
export function tdsRowFor(rows, { nature, payee }) {
  if (!nature) return undefined;
  let named = (rows ?? []).filter(row => (row.names ?? [row.label]).some(name => same(name, nature)));
  // The Account Master calls it "TDS ON PURCHASE"; the Tax Master (TDS) holds it as its section 194Q record.
  if (!named.length && /purchase/i.test(nature)) named = (rows ?? []).filter(row => (row.names ?? [row.label]).some(name => /194\s*-?\s*q/i.test(name)));
  return named.find(row => same(row.payee, payee)) ?? named.find(row => !row.payee) ?? (named.length === 1 ? named[0] : undefined);
}
// Payment: TDS is the percent of the deductible amount, to the whole rupee; the net amount is what is paid less the TDS.
export function paymentAmounts({ amount, tdsBase, tdsPercent, tdsAmount }) {
  const number = value => Number.isFinite(Number(value)) && value !== '' && value !== null && value !== undefined ? Number(value) : 0;
  const pay = number(amount), base = tdsBase === '' || tdsBase === undefined || tdsBase === null ? pay : number(tdsBase);
  // A TDS amount typed by hand stands; otherwise it is the percent of the deductible amount, to the whole rupee.
  const worked = Math.round(base * number(tdsPercent) / 100);
  const tds = tdsAmount === '' || tdsAmount === undefined || tdsAmount === null ? worked : number(tdsAmount);
  return { amount: pay, tdsBase: base, tds, worked, net: Math.round((pay - tds + Number.EPSILON) * 100) / 100 };
}
export const paymentModes = ['RTGS', 'NEFT', 'IMPS', 'Cheque', 'Cash'];
// The narration is written from the order, so nobody types it.
export function paymentNarration({ party, number, amount, mode, reference, date }) {
  if (!party || !(Number(amount) > 0)) return '';
  return 'Being amount paid against ' + party + ' Purchase Order No. : ' + (number || 'to be numbered on save') + ' Amt : ' + Number(amount)
    + (mode ? ', vide ' + mode + (reference ? ' No. : ' + reference : '') + (date ? ', Dated : ' + date.split('-').reverse().join('-') : '') : '');
}
