import { review, ratePerKL, otherSite } from './review-masters.mjs';
import { purchasing } from './purchasing.mjs';
import { receiving } from './receiving.mjs';
import { stockEntries } from './stock-entries.mjs';
import { accountsAndClose } from './accounts-and-close.mjs';
import { entryPolicy } from './entry-policy.mjs';
import { siteAverageRate } from './site-valuation.mjs';
import { byId } from './catalog.mjs';
import { formatIndentNumber } from './indent-details.mjs';

export const round = value => Math.round((value + Number.EPSILON) * 10000) / 10000;
export const money = value => Math.round((value + Number.EPSILON) * 100) / 100;
export function requireValue(test,message) { if (!test) throw Error(message); }
export function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
export function businessDay(now = new Date()) {
  return new Date(now.getTime() + (5.5-review.cutOffHour)*3600000).toISOString().slice(0,10);
}
export function dayBefore(day, days = 1) { return new Date(Date.parse(day)-days*86400000).toISOString().slice(0,10); }
const positiveFields = new Set(['litres','sent','received','acceptedQty','amount','rate','rateBefore','rateAfter','total','advanceAmount','invoiceQty']);
// A name that may be picked from its list or typed by hand (the transporter of a purchase order, which its schedule and GRN
// then carry). One that is in the list, however it is typed, is the listed one; any other is kept in capitals, as the masters are.
function typedName(field,value) {
  const fold = text => String(text).trim().replace(/\s+/g,' ').toUpperCase(), name = fold(value);
  const listed = field.options?.find(option => option === value) ?? field.options?.find(option => fold(option) === name);
  if (listed !== undefined) return listed;
  requireValue(name.length >= 3 && name.length <= 120 && /\p{L}/u.test(name),'Type the full name of the ' + field.label.toLowerCase() + ' (3 to 120 letters), or pick it from the list.');
  return name;
}

export function validateFields(type,input) {
  const data = {};
  for (const field of type.fields) {
    const raw = input[field.key] ?? field.default;
    if (field.type === 'file') {
      if (raw?.length) data[field.key] = raw;
      else requireValue(field.optional,field.missing ?? 'Add ' + field.label.toLowerCase() + '.');
      continue;
    }
    if (field.type === 'rows') {
      let rows = raw;
      if (typeof raw === 'string' && raw.trim()) { try { rows = JSON.parse(raw); } catch { rows = null; } }
      else if (typeof raw === 'string') rows = [];
      requireValue(rows === undefined || (Array.isArray(rows) && rows.length <= 50),'Check the rows in ' + field.label + '.');
      const kept = (rows ?? []).filter(row => row && typeof row === 'object' && !Array.isArray(row))
        .map((row,index) => {
          try { return validateFields({ fields: field.columns }, row); }
          catch (error) { throw Object.assign(error, { message: field.label + ' row ' + (index + 1) + ': ' + error.message }); }
        });
      if (kept.length) data[field.key] = kept;
      else requireValue(field.optional,'Add ' + field.label.toLowerCase() + '.');
      continue;
    }
    const value = typeof raw === 'number' || typeof raw === 'string' ? String(raw).trim() : '';
    if (!value) { requireValue(field.optional,'Enter ' + field.label + '.'); continue; }
    requireValue(value.length <= 2000,field.label + ' is too long.');
    if (field.type === 'number') {
      requireValue(/^-?\d+(\.\d+)?$/.test(value) && Number.isFinite(Number(value)) && Math.abs(Number(value)) <= 1e12,'Enter a valid number for ' + field.label + '.');
      requireValue(field.key === 'temperature' || Number(value) >= 0,field.label + ' cannot be negative.');
      // A quantity, rate or amount of zero records nothing, so it is refused like a negative one. A rate component may be zero.
      if (positiveFields.has(field.key) && !field.zero) requireValue(Number(value) > 0,field.label + ' must be more than zero.');
      if (field.step===1) requireValue(Number.isSafeInteger(Number(value)),field.label+' must be a whole number.');
      if (field.max!==undefined) requireValue(Number(value)<=field.max,field.label+' must be at most '+field.max+'.');
      data[field.key] = Number(value);
    } else {
      const selected = field.oldOptions?.get(value) ?? (field.typed ? typedName(field,value) : value);
      if (field.options && !field.typed) requireValue(field.options.includes(selected),'Choose a listed ' + field.label + '.');
      if (field.type === 'date') requireValue(validDate(value),'Choose a valid date for ' + field.label + '.');
      if (field.type === 'month') requireValue(/^\d{4}-(0[1-9]|1[0-2])$/.test(value),'Choose a valid month.');
      data[field.key] = selected;
    }
  }
  return data;
}

export function evaluate(doc, all, moves, policy = entryPolicy(), siteConfig) {
  const { site, day, id } = doc;
  const records = all.filter(row => row.id !== id && row.site === site && row.day <= day);
  const posted = type => records.filter(row => row.type === type && row.status === 'Posted');
  // A PO amendment awaiting approval does not hold indent quantity of its own, and the order it amends gives way to it.
  const reserved = type => all.filter(row => row.site === site && row.id !== id && row.type === type && !['Draft','Returned','Superseded'].includes(row.status)
    && !row.data?.amendOf && !(doc.data?.amendOf && row.id === doc.data.amendOf));
  function linked(key,type) {
    const found = posted(type).find(row => row.id === doc.data[key]);
    if (found) return found;
    // The entry this one is made against cannot be used: say which entry, and exactly why.
    const name = byId[type]?.name ?? 'entry', chosen = all.find(row => row.id === doc.data[key] && row.type === type);
    const shown = value => String(value ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');
    requireValue(doc.data[key],'Choose the ' + name + ' this entry is made against.');
    requireValue(chosen,'The chosen ' + name + ' could not be found. It may have been deleted. Choose it again.');
    const which = name + (chosen.number ? ' ' + formatIndentNumber(chosen.number) : '');
    requireValue(chosen.site === site,'The ' + which + ' belongs to another site (' + chosen.site + '). Choose one of this site, or change the site of this entry.');
    requireValue(chosen.status !== 'Draft','The ' + which + ' is still a draft. Save it before using it here.');
    requireValue(chosen.status !== 'Saved','The ' + which + ' is saved but not yet approved. It can be used once it is approved.');
    requireValue(chosen.status !== 'Awaiting approval','The ' + which + ' is awaiting approval. It can be used once it is approved.');
    requireValue(chosen.status !== 'Returned','The ' + which + ' was returned for correction. It can be used once it is corrected and approved.');
    requireValue(chosen.status === 'Posted','The ' + which + ' is ' + String(chosen.status).toLowerCase() + ' and cannot be used. Choose another.');
    requireValue(chosen.day <= day,'This entry is dated ' + shown(day) + ', before the ' + which + ' dated ' + shown(chosen.day) + '. Choose ' + shown(chosen.day) + ' or a later date.');
    requireValue(false,'The ' + which + ' cannot be used here. Choose it again.');
  }
  const location = code => siteConfig?.storage.find(row=>row.code===code);
  const balance = (storage, atSite = site) => round((siteConfig ? location(storage)?.opening : (storage === review.tank.label ? review.tank.opening : review.bowser.opening))
    + moves.filter(m => m.site === atSite && m.storage === storage && m.day <= day).reduce((a,m)=>a+m.litres,0));
  const sum = (rows,field) => round(rows.reduce((total,row)=>total+Number(row.result[field] ?? 0),0));
  const cost = (throughDay=day) => {
    if (siteConfig) return siteAverageRate(siteConfig,all,site,throughDay);
    const grns = posted('E7').filter(r=>r.day<=throughDay);
    const litres = review.tank.opening + review.bowser.opening;
    return (litres*ratePerKL()+grns.reduce((v,r)=>v+r.result.accepted*r.result.landed,0)) / (litres+sum(grns,'accepted'));
  };
  const ctx = { doc, all, records, posted, reserved, linked, balance, sum, cost, other:otherSite(site), limits: policy.limits, siteConfig };
  const run = purchasing[doc.type] ?? receiving[doc.type] ?? stockEntries[doc.type] ?? accountsAndClose[doc.type];
  requireValue(run,'This entry is generated by Pulse.');
  const result = policy.approvals(doc, run(doc.data,ctx));
  for (const move of result.moves ?? []) {
    const next = round(balance(move.storage,move.site ?? site) + move.litres);
    const maximum = siteConfig ? location(move.storage)?.safe : (move.storage === review.tank.label ? review.tank.safe : review.bowser.capacity);
    requireValue(next >= 0 && next <= maximum,'This movement exceeds available stock or storage capacity at ' + move.storage + '.');
  }
  return result;
}

// An entry is dated today or within the three days before it (72 hours), never later. An entry already saved with an
// older date keeps that date; the limit applies when an entry is made or its date is changed.
// DIESEL_ENTRY_DATE_WINDOW_DAYS changes the number of days, and "off" lifts the limit, for example while a site's
// backlog is entered at go-live.
export function entryDateWindow(env = process.env) {
  const set = String(env.DIESEL_ENTRY_DATE_WINDOW_DAYS ?? '').trim().toLowerCase();
  if (['off', 'none', '0'].includes(set)) return null;
  const days = Number.parseInt(set, 10);
  return Number.isSafeInteger(days) && days > 0 ? days : 3;
}
// For now every entry can be dated back to this day, by everyone who makes it (owner, 30-12-2026): the backlog since
// then is being entered. Set it to '' to put the usual limit back; nothing else needs to change.
export const ENTRIES_FROM = '2026-12-20';
// The earliest date allowed, or '' when there is no limit.
export function earliestEntryDay(today, days = entryDateWindow()) {
  if (days === null) return '';
  const usual = new Date(Date.parse(today + 'T00:00:00Z') - days * 864e5).toISOString().slice(0, 10);
  return ENTRIES_FROM && ENTRIES_FROM < usual ? ENTRIES_FROM : usual;
}
// A Payment advice (E3) could be dated back to this day before the others were opened. Set it to '' with ENTRIES_FROM
// to go back to the usual limit.
export const PAYMENT_ADVICE_FROM = '2026-12-20';
export function earliestDayFor(type, today) {
  const earliest = earliestEntryDay(today);
  return type === 'E3' && PAYMENT_ADVICE_FROM && PAYMENT_ADVICE_FROM < earliest ? PAYMENT_ADVICE_FROM : earliest;
}
const usualDay = today => new Date(Date.parse(today + 'T00:00:00Z') - (entryDateWindow() ?? 0) * 864e5).toISOString().slice(0, 10);
export const tooOldFor = (type, today) => earliestDayFor(type, today) === usualDay(today) ? 'Choose a date within the last ' + entryDateWindow() + ' days. Older dates are not allowed.'
  : 'Choose a date from ' + earliestDayFor(type, today).split('-').reverse().join('-') + ' to today. Older dates are not allowed.';
// The earliest date the date box offers for this entry.
export const entryDayMin = (today, doc) => { const earliest = earliestDayFor(doc.type, today); return earliest && doc.rev > 0 && doc.day < earliest ? doc.day : earliest; };
