// Every date shown to a person reads DD-MM-YYYY; a time with it reads DD-MM-YYYY HH:MM AM, in India time.
// A date formatter is slow to make, so one is made for each set of options and kept.
const formatters = new Map();
const formatter = options => {
  const key = JSON.stringify(options);
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', ...options }));
  return formatters.get(key);
};
const parts = (stamp, options) => Object.fromEntries(formatter(options).formatToParts(new Date(stamp)).map(part => [part.type, part.value]));
const valid = stamp => stamp !== undefined && stamp !== null && stamp !== '' && !Number.isNaN(new Date(stamp).getTime());

// A day kept as yyyy-mm-dd (or the start of an ISO time) as dd-mm-yyyy; anything else is returned as it is.
export const dmy = value => String(value ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})(?=$|T)/, '$3-$2-$1').replace(/^(\d{2}-\d{2}-\d{4})T.*$/, '$1');
export const isoDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
export function istDate(stamp) {
  if (!valid(stamp)) return '';
  const p = parts(stamp, { day: '2-digit', month: '2-digit', year: 'numeric' });
  return p.day + '-' + p.month + '-' + p.year;
}
const clock = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
export function istTime(stamp) {
  if (!valid(stamp)) return '';
  return clock.format(new Date(stamp)).toUpperCase();
}
export const istDateTime = stamp => valid(stamp) ? istDate(stamp) + ' ' + istTime(stamp) : '';
