// What the Voucher form offers: the sites this person passes vouchers for, the Account Master accounts with their balance
// in Diesel's vouchers, the banks used before, and the documents a voucher can be made against (Auto Ref).
import { paymentActor, paymentSites } from '../payment-advice/payment-sites.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { voucherAccounts, voucherLines } from './voucher.mjs';

const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

export function voucherChoices(actor, recordsOf) {
  const sites = paymentSites(actor), rows = sites.flatMap(place => recordsOf(place.site).filter(row => row.site === place.site));
  // Balance of each account (+ Dr, − Cr) from the posted vouchers in Diesel.
  const balance = new Map();
  for (const row of rows.filter(row => ['E21', 'E24'].includes(row.type) && row.status === 'Posted'))
    for (const line of voucherLines(row.data.lines)) balance.set(line.account.toLowerCase(), money((balance.get(line.account.toLowerCase()) ?? 0) + (line.side === 'Dr' ? line.amount : -line.amount)));
  const accounts = voucherAccounts().map(row => ({ ...row, balance: balance.get(row.name.toLowerCase()) ?? 0 }));
  const banks = [...new Set(rows.filter(row => ['E21', 'E3'].includes(row.type)).map(row => String(row.data?.bank ?? '').trim()).filter(Boolean))].sort()
    .map(name => ({ name, balance: balance.get(name.toLowerCase()) ?? 0 }));
  // Documents to make a voucher against: passed supplier bills, purchase orders and GRNs.
  const refs = [];
  for (const row of rows.filter(row => row.status === 'Posted' && ['E8', 'E2', 'E7'].includes(row.type))) {
    const kind = { E8: 'Purchase Bill Pass', E2: 'Purchase Order', E7: 'GRN' }[row.type];
    const party = row.type === 'E8' ? row.data.party ?? row.result.supplier : row.data.supplier ?? row.result.supplier;
    const amount = row.type === 'E8' ? row.result.pbAmount ?? row.result.payable ?? row.result.amount : row.type === 'E2' ? row.result.value : row.result.landedCost ?? row.result.value;
    if (!party || !(Number(amount) > 0)) continue;
    refs.push({ id: row.id, no: formatIndentNumber(row.number || ''), kind, party, bill: row.type === 'E8' ? row.data.bill ?? '' : row.data.refDocNo ?? '', day: row.day, amount: money(amount) });
  }
  refs.sort((a, b) => b.day.localeCompare(a.day));
  return { sites: sites.map(place => place.name), accounts, banks, refs };
}

// A voucher is filed under the site chosen as its Location, worked as Accounts there.
export function voucherWriter(actor, location, savedSite, noun = 'voucher') {
  const place = paymentSites(actor).find(row => row.name === location || row.site === location);
  if (!place) throw Error('Select a Location you pass ' + noun + 's for.');
  if (savedSite && savedSite !== place.site) throw Error('A saved ' + noun + ' keeps its Location. Start a new ' + noun + ' for ' + location + '.');
  const writer = paymentActor(actor, place.site);
  if (!writer) throw Error('You may not pass ' + noun + 's at ' + location + '. Ask for the Accounts Executive role there.');
  return writer;
}
