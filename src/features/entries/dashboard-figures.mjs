import { dmy } from '../date-format/date-format.mjs';
// Figures for the Diesel Dashboard, worked out from saved entries and the stock book only. Nothing here is estimated:
// a figure with no entries behind it is zero, and a figure that cannot be worked out is null (shown as —).

const iso = date => date.toISOString().slice(0, 10);
const addDays = (day, days) => iso(new Date(Date.parse(day + 'T00:00:00Z') + days * 864e5));
const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '');

// The financial year runs from 1 April.
export function financialYear(day) {
  const [year, month] = day.split('-').map(Number), start = month >= 4 ? year : year - 1;
  return { from: start + '-04-01', label: 'FY ' + start + '-' + String(start + 1).slice(2) };
}

export function presets(today) {
  const [year, month] = today.split('-').map(Number), quarter = Math.floor((month - 1) / 3) * 3 + 1;
  const two = value => String(value).padStart(2, '0'), year_ = financialYear(today);
  return [
    { id: 'today', label: 'Today', from: today }, { id: '7d', label: '7 Days', from: addDays(today, -6) },
    { id: '30d', label: '30 Days', from: addDays(today, -29) }, { id: 'month', label: 'This Month', from: year + '-' + two(month) + '-01' },
    { id: 'quarter', label: 'This Quarter', from: year + '-' + two(quarter) + '-01' }, { id: 'fy', label: year_.label, from: year_.from },
  ];
}

// The period asked for: a preset, or a custom from and to. Anything unreadable falls back to the last 30 days.
export function period(query, today) {
  const list = presets(today);
  // group: how the charts' points are grouped — day, week or month — or '' to choose by the length of the period.
  const group = ['day', 'week', 'month'].includes(query.group) ? query.group : '';
  if (isDay(query.from) && isDay(query.to) && query.from <= query.to && !query.preset) return { preset: '', from: query.from, to: query.to, group };
  const preset = list.find(row => row.id === query.preset) ?? list[2];
  return { preset: preset.id, from: preset.from, to: today, group };
}

// The period of the same length that ended the day before this one began.
export function previousPeriod({ from, to }) {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  return { from: addDays(from, -days), to: addDays(from, -1) };
}

const number = value => typeof value === 'number' && Number.isFinite(value) ? value : Number.isFinite(Number(value)) && value !== '' && value !== null ? Number(value) : 0;
const round2 = value => Math.round(value * 100) / 100;
const total = (rows, pick) => round2(rows.reduce((sum, row) => sum + number(pick(row)), 0));
const rate = (value, litres) => litres > 0 ? round2(value / litres) : null;

// One point for each day, week or month, depending on how long the period is.
function buckets(from, to, group = '') {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1, list = [];
  const by = group || (days <= 31 ? 'day' : days <= 120 ? 'week' : 'month');
  // Points are labelled as the prototype labels them: "14 Nov".
  const short = dmy;
  if (by === 'day') for (let day = from; day <= to; day = addDays(day, 1)) list.push({ from: day, to: day, label: short(day) });
  else if (by === 'week') for (let day = from; day <= to; day = addDays(day, 7)) {
    const end = addDays(day, 6) > to ? to : addDays(day, 6);
    list.push({ from: day, to: end, label: short(day) });
  } else for (let day = from; day <= to;) {
    const [year, month] = day.split('-').map(Number), next = month === 12 ? (year + 1) + '-01-01' : year + '-' + String(month + 1).padStart(2, '0') + '-01';
    const end = addDays(next, -1) > to ? to : addDays(next, -1);
    list.push({ from: day, to: end, label: new Date(day + 'T00:00:00Z').toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' }) + ' ' + String(year).slice(2) });
    day = next;
  }
  return { list, per: { day: 'daily', week: 'weekly', month: 'monthly' }[by], days };
}

// Rows grouped by a name, summed, largest first.
function grouped(rows, nameOf, fields) {
  const groups = new Map();
  for (const row of rows) {
    const name = String(nameOf(row) ?? '').trim() || 'Not recorded', group = groups.get(name) ?? { name, count: 0 };
    group.count += 1;
    for (const [key, pick] of Object.entries(fields)) group[key] = round2((group[key] ?? 0) + number(pick(row)));
    groups.set(name, group);
  }
  return [...groups.values()];
}

const supplierOf = row => row.result?.supplier ?? row.data?.supplier ?? row.data?.party;
const litresOf = row => row.result?.litres ?? row.data?.litres;
// What a GRN's diesel is worth in the stock book: its litres at the landed rate (diesel and To Pay freight), so the money on
// the Dashboard's cards adds up as the litres do. A receipt saved without a landed rate is worth its diesel amount.
const landedValue = row => {
  const r = row.result ?? {}, perLitre = number(r.landedRate) || number(r.landed) / 1000;
  return perLitre > 0 ? number(r.accepted) * perLitre : r.value;
};

// rows: saved entries of the chosen sites (all dates, so a bill booked later still clears its GRN).
// movements: the stock book's movements [{ site, storage, qty, date, ... }] of the chosen sites.
// siteName: site key → name. vehicleType: vehicle number → equipment type, from the Equipment Master.
export function dashboardFigures(rows, { from, to, group = '' }, { movements = [], siteName = site => site, vehicleType = () => '' } = {}) {
  const saved = rows.filter(row => row.rev > 0 && !['Draft', 'Superseded'].includes(row.status));
  const inPeriod = saved.filter(row => row.day >= from && row.day <= to);
  const of = (...types) => inPeriod.filter(row => types.includes(row.type));
  const posted = (...types) => of(...types).filter(row => row.status === 'Posted');
  const grns = posted('E7'), issues = posted('E11', 'E25'), orders = of('E2').filter(row => row.status !== 'Rejected' && !row.data?.amendOf), bills = posted('E8');
  const received = total(grns, row => row.result?.accepted), issued = total(issues, litresOf);
  const invoiced = total(grns, row => row.result?.invoiceLitres), shortage = total(grns, row => row.result?.shortage);
  const receivedValue = total(grns, row => row.result?.value);
  const ordered = total(orders, row => row.result?.litres), orderValue = total(orders, row => row.result?.value);
  const { list, per, days } = buckets(from, to, group);
  const between = (set, bucket) => set.filter(row => row.day >= bucket.from && row.day <= bucket.to);

  // A site's closing stock is the total of all its storage locations: everything moved in less everything moved out, to that day.
  const stockOn = day => {
    const sites = new Map();
    for (const move of movements) if (move.date <= day) sites.set(move.site, round2((sites.get(move.site) ?? 0) + number(move.qty)));
    return sites;
  };
  const closingSites = stockOn(to), closing = movements.length ? round2([...closingSites.values()].reduce((sum, qty) => sum + qty, 0)) : null;
  // Opening stock: what every storage location held at the start of the period, the day before it begins. The opening stock
  // brought from the old software is an opening even when its date falls inside the period: it was never received or issued.
  const broughtIn = move => move.type === 'Opening' && move.date >= from && move.date <= to;
  const openingMoves = movements.filter(move => move.date < from || broughtIn(move));
  const opening = movements.length ? total(openingMoves, move => move.qty) : null;
  // The same stock in rupees, each litre at the landed rate of the GRN (or opening) it came from.
  const openingValue = movements.length ? total(openingMoves, move => move.value) : null;
  const closingValue = movements.length ? total(movements.filter(move => move.date <= to), move => move.value) : null;
  // The average daily issue runs from the first fuel issue ever made at these sites, when that falls inside the period: the
  // days before Diesel was in use are not days of nil issue, and counting them would overstate the days of cover.
  const firstIssue = saved.filter(row => row.type === 'E11' && row.status === 'Posted').reduce((first, row) => !first || row.day < first ? row.day : first, '');
  const issueDays = firstIssue > from && firstIssue <= to ? Math.round((Date.parse(to) - Date.parse(firstIssue)) / 864e5) + 1 : days;
  const daily = issued / issueDays, daysOfCover = closing !== null && daily > 0 ? Math.round(closing / daily * 10) / 10 : null;

  // A GRN is pending a bill until a posted purchase bill points to it.
  const billed = new Set(saved.filter(row => row.type === 'E8' && row.status === 'Posted').map(row => row.data?.grn));
  const pending = grns.filter(row => !billed.has(row.id));
  const siteTransfers = of('E19', 'E12'), internalTransfers = of('E20', 'E10A', 'E10B');

  return {
    per, days,
    overview: { opening, openingValue, openingBroughtIn: movements.some(broughtIn), received, receivedValue: total(grns, landedValue), grns: grns.length,
      issued, issuedValue: total(issues, row => row.result?.value), fuelEntries: issues.length, closing, closingValue, shortage, shortagePercent: invoiced ? round2(shortage / invoiced * 100) : null, daysOfCover },
    buy: { indents: of('E1').length, orders: orders.length, ordered, orderValue, averageRate: rate(orderValue, ordered), payments: of('E3').length,
      paid: total(posted('E3'), row => row.result?.amount) },
    receive: { grns: grns.length, received, invoiced, shortage, shortagePercent: invoiced ? round2(shortage / invoiced * 100) : null, value: receivedValue },
    stock: { closing, daysOfCover, siteTransfers: siteTransfers.length, internalTransfers: internalTransfers.length },
    issue: { issued, fuelEntries: issues.length, perDay: round2(daily), issueDays, secondFills: issues.filter(row => row.result?.secondFill).length },
    // Second fillings of a vehicle in one shift, for the in-charge to review: newest first.
    secondFills: issues.filter(row => row.result?.secondFill).toSorted((a, b) => (b.day + (b.created ?? '')).localeCompare(a.day + (a.created ?? ''))),
    accounts: { bills: bills.length, billValue: total(bills, row => row.result?.pbAmount ?? row.result?.payable ?? row.result?.amount),
      pending: pending.length, pendingValue: total(pending, row => row.result?.value), payments: of('E3').length },
    trend: list.map(bucket => {
      const g = between(grns, bucket), o = between(orders, bucket), gl = total(g, row => row.result?.accepted), gv = total(g, row => row.result?.value);
      const ol = total(o, row => row.result?.litres), ov = total(o, row => row.result?.value);
      // Each point keeps its dates (a bar opens its records) and each site's share (bars stack by site).
      const sites = grouped(g, row => siteName(row.site), { received: row => row.result?.accepted, value: row => row.result?.value });
      return { label: bucket.label, from: bucket.from, to: bucket.to, sites, received: gl, issued: total(between(issues, bucket), litresOf), purchaseValue: gv, purchaseRate: rate(gv, gl),
        ordered: ol, orderRate: rate(ov, ol), closing: movements.length ? round2([...stockOn(bucket.to).values()].reduce((sum, qty) => sum + qty, 0)) : null };
    }),
    stockBySite: [...closingSites].map(([site, litres]) => ({ name: siteName(site), litres })).sort((a, b) => b.litres - a.litres),
    poBySupplier: grouped(orders, supplierOf, { litres: row => row.result?.litres, value: row => row.result?.value })
      .map(row => ({ ...row, rate: rate(row.value, row.litres) })).sort((a, b) => b.value - a.value),
    shortageBySupplier: grouped(grns, supplierOf, { shortage: row => row.result?.shortage, invoiced: row => row.result?.invoiceLitres })
      .map(row => ({ ...row, percent: row.invoiced ? round2(row.shortage / row.invoiced * 100) : 0 })).sort((a, b) => b.percent - a.percent),
    grnsBySite: grouped(grns, row => siteName(row.site), {}).sort((a, b) => b.count - a.count),
    issueByType: grouped(issues, row => vehicleType(row.data?.vehicle) || 'Not in Equipment Master', { litres: litresOf }).sort((a, b) => b.litres - a.litres),
    issueByShift: grouped(issues, row => row.data?.shift, { litres: litresOf }).sort((a, b) => ['Morning', 'Evening', 'Night'].indexOf(a.name) - ['Morning', 'Evening', 'Night'].indexOf(b.name)),
    pendingBySite: grouped(pending, row => siteName(row.site), { value: row => row.result?.value }).sort((a, b) => b.value - a.value),
    billBySupplier: grouped(bills, supplierOf, { value: row => row.result?.pbAmount ?? row.result?.payable ?? row.result?.amount }).sort((a, b) => b.value - a.value),
    recent: (...types) => of(...types).toSorted((a, b) => (b.day + (b.updated ?? b.created ?? '')).localeCompare(a.day + (a.updated ?? a.created ?? ''))).slice(0, 7),
  };
}
