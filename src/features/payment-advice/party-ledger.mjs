// A party's ledger: its opening balance from the Account Master (carried over from the books before Diesel), then every
// posted Diesel voucher line on the party's account from the opening date, giving total debit, total credit and the
// current balance.
import { formatIndentNumber } from '../entries/indent-details.mjs';

const cents = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const one = value => String(Array.isArray(value) ? value.find(Boolean) ?? '' : value ?? '').trim();
const signed = (amount, side) => side === 'Cr' ? -amount : amount;
const sided = value => ({ amount: Math.abs(cents(value)), side: cents(value) < 0 ? 'Cr' : 'Dr' });

// The opening saved on the party's Account Master record, or null when none is recorded.
export function partyOpening(records, party) {
  const name = one(party).toUpperCase();
  const record = (records ?? []).find(row => row?.values && row.status !== 'deleted' && one(row.values['A/C Name']).toUpperCase() === name);
  const v = record?.values ?? {}, amount = Number(one(v['Opening Balance (₹)']));
  if (!record || one(v['Opening Balance (₹)']) === '' || !Number.isFinite(amount)) return null;
  return { amount: cents(amount), side: one(v['Opening Dr/Cr']) === 'Cr' ? 'Cr' : 'Dr', asOn: one(v['Opening as on']), code: one(v['A/C Code']) };
}

const istDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
// 1 April of the financial year that holds the given day (yyyy-mm-dd).
export function financialYearStart(day = istDay()) {
  const [year, month] = String(day).split('-').map(Number);
  return `${month >= 4 ? year : year - 1}-04-01`;
}

// The ledger for the current financial year: the opening is always the balance on its first day (1 April) — the Account
// Master opening plus any Diesel entries between that opening's date and 1 April — then this year's entries, newest
// first, each with the running balance after it.
export function partyLedger(rows, party, records = [], { today = istDay() } = {}) {
  const name = one(party).toUpperCase(), master = partyOpening(records, party), fyStart = financialYearStart(today);
  const from = master?.asOn && master.asOn > fyStart ? master.asOn : fyStart;
  let carried = master ? signed(master.amount, master.side) : 0;
  const entries = [];
  for (const row of rows ?? []) {
    if (row.type !== 'E21' || row.status !== 'Posted') continue;
    const day = String(row.day ?? '');
    if (master?.asOn && day < master.asOn) continue;
    for (const line of row.result?.lines ?? row.data?.lines ?? []) {
      if (one(line.account).toUpperCase() !== name) continue;
      const amount = cents(line.amount), dr = line.side === 'Cr' ? 0 : amount, cr = line.side === 'Cr' ? amount : 0;
      if (day < from) { carried += dr - cr; continue; }
      entries.push({ id: row.id, day: row.day, number: formatIndentNumber(row.number || ''), kind: row.data?.voucherType ?? row.result?.voucherType ?? 'Voucher', dr, cr });
    }
  }
  entries.sort((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.number).localeCompare(String(b.number)));
  let running = carried;
  for (const entry of entries) { running += entry.dr - entry.cr; entry.balance = sided(running); }
  entries.reverse();
  const debit = cents(entries.reduce((sum, row) => sum + row.dr, 0)), credit = cents(entries.reduce((sum, row) => sum + row.cr, 0));
  const opening = master || carried ? { ...sided(carried), asOn: from, master: Boolean(master) } : null;
  return { party: one(party), code: master?.code ?? '', opening, debit, credit, balance: sided(carried + debit - credit), entries, financialYear: fyStart };
}
