// One rate at a time for a supplier, depot, location and price basis. A new rate closes the earlier open-ended rate
// the day before it starts; any other overlap of dates is refused, naming the rate it overlaps.
const text = value => String(value ?? '').trim().toLowerCase();
const same = (a, b) => ['Supplier', 'Depot', 'Location', 'Price basis (EXMI / Delivered)'].every(key => text(a[key]) === text(b[key]));
const end = value => value || '9999-12-31';
const dmy = value => String(value ?? '').split('-').reverse().join('-');
export const dayBefore = day => new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);

// What saving this rate does to the others: the rates it closes, or the reason it cannot be saved.
export function ratePeriods(values, records, exceptId) {
  const from = values['Effective from'], to = values['Effective to'];
  if (!from) return { close: [] };
  const clash = records.filter(record => record.id !== exceptId && record.status !== 'deleted' && record.values && same(record.values, values)
    && record.values['Effective from'] <= end(to) && from <= end(record.values['Effective to']));
  const close = clash.filter(record => !record.values['Effective to'] && record.values['Effective from'] < from);
  const blocking = clash.filter(record => !close.includes(record));
  if (blocking.length) {
    return { close: [], error: 'This rate was not saved because its dates overlap ' + blocking.map(record => 'rate ' + record.code + ' ('
      + dmy(record.values['Effective from']) + ' to ' + (record.values['Effective to'] ? dmy(record.values['Effective to']) : 'open') + ')').join(', ')
      + ' for the same supplier, depot, location and price basis. Change the Effective from or Effective to date, or edit that rate.' };
  }
  return { close, closeOn: dayBefore(from) };
}

// Short Rate IDs, RM/26-27/00001 onward, in the order rates were first saved in each financial year. Deleted rates keep
// their number, so a Rate ID never moves to another rate.
const created = record => record.changes?.[0]?.at ?? record.createdAt ?? record.updatedAt ?? '';
const yearOf = stamp => { const d = new Date(stamp); const y = d.getUTCFullYear() - (d.getUTCMonth() < 3 ? 1 : 0); return String(y % 100).padStart(2, '0') + '-' + String((y + 1) % 100).padStart(2, '0'); };
export function rateIds(records) {
  const ids = new Map(), counts = new Map();
  for (const record of [...records].sort((a, b) => created(a).localeCompare(created(b)) || String(a.code).localeCompare(String(b.code)))) {
    const year = created(record) ? yearOf(created(record)) : '26-27', n = (counts.get(year) ?? 0) + 1;
    counts.set(year, n); ids.set(record.id, 'RM/' + year + '/' + String(n).padStart(5, '0'));
  }
  return ids;
}
