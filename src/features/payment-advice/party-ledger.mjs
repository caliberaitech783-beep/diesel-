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

export function partyLedger(rows, party, records = []) {
  const name = one(party).toUpperCase(), opening = partyOpening(records, party);
  const entries = [];
  for (const row of rows ?? []) {
    if (row.type !== 'E21' || row.status !== 'Posted') continue;
    if (opening?.asOn && String(row.day ?? '') < opening.asOn) continue;
    for (const line of row.result?.lines ?? row.data?.lines ?? []) {
      if (one(line.account).toUpperCase() !== name) continue;
      const amount = cents(line.amount);
      entries.push({ id: row.id, day: row.day, number: formatIndentNumber(row.number || ''), kind: row.data?.voucherType ?? row.result?.voucherType ?? 'Voucher',
        dr: line.side === 'Cr' ? 0 : amount, cr: line.side === 'Cr' ? amount : 0 });
    }
  }
  entries.sort((a, b) => String(b.day).localeCompare(String(a.day)));
  const debit = cents(entries.reduce((sum, row) => sum + row.dr, 0)), credit = cents(entries.reduce((sum, row) => sum + row.cr, 0));
  const balance = sided((opening ? signed(opening.amount, opening.side) : 0) + debit - credit);
  return { party: one(party), code: opening?.code ?? '', opening, debit, credit, balance, entries };
}
