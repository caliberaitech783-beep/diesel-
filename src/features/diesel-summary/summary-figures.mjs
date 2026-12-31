// The figures of a Telegram summary for a period: stock in and out per site from the Stock Statement's movements,
// the vehicles that took the most, GRN shortages, money passed and paid, and what is still waiting. One text per site.
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySites } from '../entries/entry-sites.mjs';
import { locationName } from '../entries/site-locations.mjs';
import { formatIndentNumber } from '../entries/indent-details.mjs';

const litres = value => Math.round(Number(value) || 0).toLocaleString('en-IN') + ' L';
const rupees = value => '₹ ' + (Math.round((Number(value) || 0) * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = day => String(day ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');
const addDays = (day, days) => { const date = new Date(day + 'T00:00:00Z'); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
const received = new Set(['GRN', 'Inter Unit Transfer In', 'Stock Journal Increase']);

// The sites a recipient sees: every site, those under a location, or one site.
export function sitesFor(scope) {
  if (!scope || scope === 'All sites') return entrySites;
  const bySite = entrySites.filter(row => canonicalSite(row.name) === canonicalSite(scope) || row.site === scope);
  return bySite.length ? bySite : entrySites.filter(row => locationName(row.site) === scope);
}

// What one site did in a period. moves: the Stock Statement movements; docs: every saved entry.
export function siteFigures({ site, from, to, moves, docs, limits = {} }) {
  const key = canonicalSite(site.name), mine = moves.filter(move => canonicalSite(move.site) === key || move.site === site.site);
  const upTo = day => mine.filter(move => move.date <= day).reduce((sum, move) => sum + Number(move.qty || 0), 0);
  const inPeriod = mine.filter(move => move.date >= from && move.date <= to);
  const opening = upTo(addDays(from, -1)), closing = upTo(to);
  const inward = inPeriod.filter(move => received.has(move.type)).reduce((sum, move) => sum + Number(move.qty), 0);
  const issues = inPeriod.filter(move => /^(Diesel|Chargeable) Issue$/.test(move.type)), issued = -issues.reduce((sum, move) => sum + Number(move.qty), 0);
  const vehicles = new Map();
  for (const move of issues) vehicles.set(move.party || '—', (vehicles.get(move.party || '—') ?? 0) - Number(move.qty));
  const top = [...vehicles].sort((a, b) => b[1] - a[1]).slice(0, 5);
  // Days of stock: the closing stock over the average daily issue of the last 7 days.
  const week = -mine.filter(move => /^(Diesel|Chargeable) Issue$/.test(move.type) && move.date > addDays(to, -7) && move.date <= to).reduce((sum, move) => sum + Number(move.qty), 0) / 7;
  const days = week > 0 ? closing / week : null;
  const here = doc => doc.site === site.site || canonicalSite(doc.site) === key;
  const ofSite = docs.filter(here), within = day => day >= from && day <= to;
  const shortages = ofSite.filter(doc => doc.type === 'E7' && doc.status === 'Posted' && within(doc.day) && Number(doc.result?.shortage) > (limits.shortage ?? 50))
    .map(doc => litres(doc.result.shortage) + ' on ' + formatIndentNumber(doc.number) + (doc.result.vehicle ? ' (' + doc.result.vehicle + ')' : ''));
  const sum = (rows, value) => rows.reduce((total, doc) => total + (Number(value(doc)) || 0), 0);
  const bills = ofSite.filter(doc => doc.type === 'E8' && doc.status === 'Posted' && within(doc.data?.passDate ?? doc.day));
  const payments = ofSite.filter(doc => doc.type === 'E3' && ['Awaiting Treasury', 'Awaiting payment', 'Posted'].includes(doc.status) && within(doc.day));
  const freight = ofSite.filter(doc => doc.type === 'E9' && doc.status === 'Posted' && within(doc.day));
  const count = test => ofSite.filter(test).length;
  const pending = [['Indents to approve', count(doc => doc.type === 'E1' && doc.status === 'Saved')], ['POs to approve', count(doc => doc.type === 'E2' && doc.status === 'Awaiting approval')],
    ['Bills to pass', count(doc => doc.type === 'E8' && doc.status === 'Draft' && doc.rev > 0)], ['Payment advices to approve', count(doc => doc.type === 'E3' && doc.status === 'Awaiting approval')],
    ['Payments with Treasury', count(doc => doc.type === 'E3' && ['Awaiting Treasury', 'Awaiting payment'].includes(doc.status))], ['IUT requests', count(doc => doc.type === 'E19' && doc.status === 'Requested')],
    ['Returned to makers', count(doc => doc.status === 'Returned')]].filter(([, n]) => n);
  return { name: site.name, opening, inward, issued, closing, days, fills: issues.length, vehicleCount: vehicles.size, top, shortages,
    bills: sum(bills, doc => doc.result?.pbAmount), billCount: bills.length, paid: sum(payments, doc => doc.result?.amount), paymentCount: payments.length,
    freight: sum(freight, doc => doc.result?.net ?? doc.result?.amount), pending, lowStock: days !== null && days < (limits.days ?? 4) };
}

export const periodTitle = { daily: 'Daily', weekly: 'Weekly', fortnight: '15-day', monthly: 'Monthly' };

// The text of one site's block.
export function siteText(f) {
  const lines = ['📍 ' + f.name, 'Opening ' + litres(f.opening), 'Received + ' + litres(f.inward), 'Issued − ' + litres(f.issued) + ' (' + f.fills + ' fills · ' + f.vehicleCount + ' vehicles)',
    'Closing ' + litres(f.closing) + (f.days !== null ? ' ≈ ' + f.days.toFixed(1) + ' days left' : '')];
  if (f.top.length) lines.push('Top: ' + f.top.map(([vehicle, qty]) => vehicle + ' ' + litres(qty)).join(' · '));
  const warn = [...(f.lowStock ? ['Stock below ' + f.days.toFixed(1) + ' days · raise an indent'] : []), ...f.shortages.map(text => 'GRN shortage ' + text)];
  if (warn.length) lines.push('⚠ ' + warn.join('\n⚠ '));
  if (f.pending.length) lines.push('Pending: ' + f.pending.map(([label, n]) => label + ' ' + n).join(' · '));
  const money = [f.billCount && 'Bills passed ' + rupees(f.bills) + ' (' + f.billCount + ')', f.paymentCount && 'Payments approved ' + rupees(f.paid) + ' (' + f.paymentCount + ')', f.freight && 'Freight ' + rupees(f.freight)].filter(Boolean);
  if (money.length) lines.push('Money: ' + money.join(' · '));
  return lines.join('\n');
}

// The whole message for one person: a heading, the company total when it covers more than one site, then each site.
export function summaryText({ kind, from, to, figures }) {
  const head = '⛽ Diesel ' + periodTitle[kind].toLowerCase() + ' summary · ' + (from === to ? dmy(to) : dmy(from) + ' to ' + dmy(to));
  const blocks = figures.map(siteText);
  if (figures.length > 1) {
    const total = key => figures.reduce((sum, f) => sum + f[key], 0);
    blocks.unshift('🏢 All sites\nReceived + ' + litres(total('inward')) + '\nIssued − ' + litres(total('issued')) + '\nClosing ' + litres(total('closing'))
      + (total('bills') ? '\nBills passed ' + rupees(total('bills')) : '') + (total('paid') ? '\nPayments approved ' + rupees(total('paid')) : ''));
  }
  return [head, ...blocks].join('\n\n');
}

// The period a summary covers, for a moment in India: the day; last Monday to Sunday; the last half month; the last month.
export function periodOf(kind, today) {
  if (kind === 'daily') return { from: today, to: today };
  if (kind === 'weekly') return { from: addDays(today, -7), to: addDays(today, -1) };
  const [year, month, day] = today.split('-').map(Number), first = (y, m) => new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
  const lastOfPrevious = addDays(first(year, month), -1);
  if (kind === 'monthly') return { from: lastOfPrevious.slice(0, 8) + '01', to: lastOfPrevious };
  return day >= 16 ? { from: first(year, month), to: addDays(today, -1) } : { from: lastOfPrevious.slice(0, 8) + '16', to: lastOfPrevious };
}
