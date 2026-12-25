// Reports on diesel issued to vehicles: the average by shift and by day, consumption over a period, and the issue register.
import { postedFills } from './fuel-fills.mjs';
import { group, r2, sum, within } from './report-sources.mjs';

const avgText = (unit, run, litres) => !(run > 0) || !(litres > 0) ? null : unit === 'km' ? r2(run / litres) : r2(litres / run);
const perUnit = unit => unit === 'km' ? 'km/L' : 'L/hr';
// Running, litres and average of some fills of one vehicle. One fill without a usable reading leaves the average out.
function figures(fills, unit) {
  if (!fills.length) return { run: null, litres: null, avg: null, bad: false };
  const bad = fills.some(fill => fill[unit] === null), run = bad ? null : r2(sum(fills, unit)), litres = r2(sum(fills, 'litres'));
  return { run, litres, avg: bad ? null : avgText(unit, run, litres), bad };
}
// The meter a vehicle's average is worked out on: kilometres for dumpers, tippers and road vehicles, hours for machines.
// A vehicle whose own meter was never usable takes the other one.
export function meterOf(type, fills) {
  const road = /dump|tipp|truck|tanker|bowser|car|jeep|bus|lmv|pickup|vehicle|trailer|camper|ambulance/i.test(type), first = road ? 'km' : 'hr', other = road ? 'hr' : 'km';
  return fills.some(fill => fill[first] !== null) || !fills.some(fill => fill[other] !== null) ? first : other;
}

const side = (name, key) => [{ key: key + 'Run', label: 'Run', type: 'n', group: name }, { key: key + 'Litres', label: 'Litres', type: 'n', group: name }, { key: key + 'Avg', label: 'Average', type: 'n2', group: name }];
export const vehicleReports = [
  { id: 'vehicle-average', name: 'Vehicle Average Report', area: 'vehicle-fuel', range: 'day',
    about: 'Average of each vehicle for the Morning shift, the Evening shift and the full day, side by side.',
    filters: ['site', 'vehicle', 'type'], columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'site', label: 'Site' }, { key: 'vehicle', label: 'Vehicle' }, { key: 'type', label: 'Type' }, { key: 'unit', label: 'Average in' },
      ...side('Morning', 'm'), ...side('Evening', 'e'), ...side('Full day', 'd'), { key: 'note', label: 'Note', flag: true }],
    totals: ['mLitres', 'eLitres', 'dLitres'],
    note: 'Running is this reading less the vehicle’s previous reading. Full day is the running of both shifts with the litres of both shifts. “Check reading” means a reading is missing, went back, or ran more than is possible, so no average is worked out from it. When several dates are chosen, each vehicle also has a Period total line at the end.',
    cards: rows => { const lines = rows.filter(row => !row.total); return [['Vehicles', new Set(lines.map(row => row.vehicle)).size], ['Litres issued', sum(lines, 'dLitres'), 'L'], ['Lines to check', lines.filter(row => row.note).length]]; },
    build(source, f) {
      const fills = postedFills(source).filter(fill => within(fill.date, f)), out = [], totals = [];
      for (const list of group(fills, fill => fill.site + '\u0000' + fill.key).values()) {
        const unit = meterOf(list[0].type, list), first = list[0];
        const line = (some, extra) => { const m = figures(some.filter(fill => fill.shift === 'Morning'), unit), e = figures(some.filter(fill => fill.shift === 'Evening'), unit), d = figures(some, unit);
          return { site: first.site, vehicle: first.vehicle, type: first.type, unit: perUnit(unit), mRun: m.run, mLitres: m.litres, mAvg: m.avg, eRun: e.run, eLitres: e.litres, eAvg: e.avg, dRun: d.run, dLitres: d.litres, dAvg: d.avg,
            note: d.bad ? 'Check reading' + (m.bad && !e.bad ? ' · Morning' : e.bad && !m.bad ? ' · Evening' : '') : '', ...extra }; };
        const byDay = group(list, fill => fill.date);
        for (const [date, some] of byDay) out.push(line(some, { date }));
        // A period total leaves out the fills without a usable reading, and says how many.
        if (byDay.size > 1) { const good = list.filter(fill => fill[unit] !== null), left = list.length - good.length;
          totals.push(line(good.length ? good : list, { date: 'Period total', total: true, ...(good.length && left ? { note: left + ' filling' + (left === 1 ? '' : 's') + ' without a usable reading left out' } : {}) })); }
      }
      const order = (a, b) => String(a.date).localeCompare(String(b.date)) || a.site.localeCompare(b.site) || a.vehicle.localeCompare(b.vehicle, 'en', { numeric: true });
      return [...out.sort(order), ...totals.sort(order)];
    } },
  { id: 'vehicle-consumption', name: 'Vehicle Diesel Consumption', area: 'vehicle-fuel', range: 'month',
    about: 'Litres issued to each vehicle and machine over a period, with hours and km run, L/hr and km/L.',
    filters: ['site', 'vehicle', 'type'], columns: [{ key: 'site', label: 'Site' }, { key: 'vehicle', label: 'Vehicle' }, { key: 'type', label: 'Type' }, { key: 'issues', label: 'Issues', type: 'n' }, { key: 'litres', label: 'Litres', type: 'n' }, { key: 'value', label: 'Value (₹)', type: 'n2' },
      { key: 'km', label: 'KM run', type: 'n' }, { key: 'kmpl', label: 'km/L', type: 'n2' }, { key: 'hr', label: 'Hours run', type: 'n' }, { key: 'lph', label: 'L/hr', type: 'n2' }, { key: 'last', label: 'Last issue', type: 'date' }, { key: 'note', label: 'Note', flag: true }],
    totals: ['issues', 'litres', 'value'], note: 'km/L and L/hr use only the fillings with a usable reading; the Note says how many have none.',
    cards: rows => [['Litres issued', sum(rows, 'litres'), 'L'], ['Vehicles', rows.length], ['Issues', sum(rows, 'issues')], ['With readings to check', rows.filter(row => row.note).length]],
    build(source, f) {
      const fills = postedFills(source).filter(fill => within(fill.date, f));
      return [...group(fills, fill => fill.site + '\u0000' + fill.key).values()].map(list => {
        const km = list.filter(fill => fill.km !== null), hr = list.filter(fill => fill.hr !== null), blank = list.filter(fill => fill.km === null && fill.hr === null).length;
        const kmRun = km.length ? r2(sum(km, 'km')) : null, hrRun = hr.length ? r2(sum(hr, 'hr')) : null;
        return { site: list[0].site, vehicle: list[0].vehicle, type: list[0].type, issues: list.length, litres: r2(sum(list, 'litres')), value: r2(sum(list, 'value')), km: kmRun, kmpl: avgText('km', kmRun, sum(km, 'litres')),
          hr: hrRun, lph: avgText('hr', hrRun, sum(hr, 'litres')), last: list.at(-1).date, note: blank ? blank + ' without a usable reading' : '' };
      }).sort((a, b) => b.litres - a.litres);
    } },
  { id: 'issue-register', name: 'Diesel Issue Register', area: 'vehicle-fuel', range: 'day',
    about: 'Every issue to a vehicle by date, shift, bowser and driver, ready to print and file.',
    filters: ['site', 'shift', 'storage', 'vehicle', 'driver'], columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'time', label: 'Time' }, { key: 'number', label: 'Entry No', type: 'doc', id: 'id' }, { key: 'site', label: 'Site' }, { key: 'shift', label: 'Shift' }, { key: 'storage', label: 'Bowser / tank' },
      { key: 'vehicle', label: 'Vehicle' }, { key: 'driver', label: 'Driver' }, { key: 'kmr', label: 'KMR', type: 'n' }, { key: 'hmr', label: 'HMR', type: 'n' }, { key: 'litres', label: 'Litres', type: 'n' }, { key: 'rate', label: 'Rate (₹/L)', type: 'n2' }, { key: 'value', label: 'Value (₹)', type: 'n2' }, { key: 'by', label: 'Made by' }, { key: 'remarks', label: 'Remarks' }],
    totals: ['litres', 'value'], cards: rows => [['Issues', rows.length], ['Litres issued', sum(rows, 'litres'), 'L'], ['Value', sum(rows, 'value'), '₹'], ['Bowsers / tanks used', new Set(rows.map(row => row.site + row.storage)).size]],
    build: (source, f) => postedFills(source).filter(fill => within(fill.date, f)).sort((a, b) => a.date.localeCompare(b.date) || a.site.localeCompare(b.site) || b.shift.localeCompare(a.shift) || String(a.time).localeCompare(String(b.time))) },
];
