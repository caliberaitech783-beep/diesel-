// Every posted Vehicle fuel issue with the running since the vehicle's previous reading, at whichever site that was.
import { inBooks, isFuelIssue, plate, pendingPosting } from '../entries/fuel-issue-masters.mjs';
import { inOrder } from '../entries/fuel-issue-rules.mjs';
import { days, no, num, r2, siteName } from './report-sources.mjs';

// More than this in the days between two readings is a wrong reading, not running.
const most = { kmr: 1000, hmr: 24 };
export function fuelFills(source) {
  const listed = new Set(source.of('E11').map(doc => doc.id)), last = new Map(), out = [];
  const types = new Map(source.vehicles.map(vehicle => [plate(vehicle.no), vehicle.type]));
  for (const doc of source.all('E11').filter(row => inBooks(row) && isFuelIssue(row)).sort(inOrder)) {
    const d = doc.data, key = plate(d.vehicle), before = last.get(key) ?? {}, run = {}, open = {};
    for (const meter of ['kmr', 'hmr']) {
      const now = d[meter], was = before[meter];
      const gap = now !== undefined && was ? r2(num(now) - num(was.value)) : null;
      run[meter] = gap !== null && gap > 0 && gap <= most[meter] * (Math.max(0, days(was.day, doc.day)) + 1) ? gap : null;
      open[meter] = was ? num(was.value) : null;
      if (now !== undefined) before[meter] = { value: now, day: doc.day };
    }
    last.set(key, before);
    if (listed.has(doc.id)) out.push({ id: doc.id, pending: doc.status === pendingPosting, number: no(doc), date: doc.day, time: d.time ?? '', site: siteName(doc.site), shift: d.shift ?? '', storage: d.storage ?? '', vehicle: d.vehicle ?? '', key, type: types.get(key) ?? '',
      driver: d.driver ?? '', kmr: d.kmr ?? null, hmr: d.hmr ?? null, km: run.kmr, hr: run.hmr, kmOpen: open.kmr, hrOpen: open.hmr, litres: num(d.litres), rate: num(doc.result?.rate), value: num(doc.result?.value), by: doc.createdBy ?? '', remarks: d.remarks ?? '' });
  }
  return out;
}
// The posted ones: what the reports list. A waiting entry only gives the next one its previous reading.
export const postedFills = source => fuelFills(source).filter(fill => !fill.pending);
