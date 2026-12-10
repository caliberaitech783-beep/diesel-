// Branch accounting for an Inter Unit Transfer. Diesel moved between two sites is booked in each site's books:
//  · on Approve & Dispatch, the giving site makes a Sale voucher: the receiving site's branch account Dr, INVENTORY DIESEL Cr;
//  · on Post receipt, the receiving site makes a Journal voucher: INVENTORY DIESEL Dr, the giving site's branch account Cr.
// Both are posted Vouchers made by Pulse at the FIFO rate the diesel left the giving site's stock: the dispatch at the
// dispatched litres, the receipt at the litres received, so each site's inventory matches its stock book. A transit
// shortage leaves that difference between the two branch accounts until it is recovered or written off.
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySites } from './entry-sites.mjs';
import { voucherAccounts } from './voucher.mjs';

export const inventoryAccount = 'INVENTORY DIESEL';
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const plain = value => String(value ?? '').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\boc\b/g, 'ob').trim().replace(/\s+/g, ' ');
const dmy = day => String(day ?? '').slice(0, 10).split('-').reverse().join('-');
const shown = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// The Account Master branch office account of a site: "Dudhichua OC" → CMPL BRANCH OFFICE DUDHICHUA OB.
// A spelling that names the site exactly wins over an alias, so Jayant OC is JAYANT OB, not JAYANT OB 2ND.
export function branchAccount(site, accounts = voucherAccounts()) {
  const offices = accounts.map(row => ({ name: row.name, place: row.name.replace(/^CM[A-Z]{2} BRANCH OFFICE\s+/i, '') })).filter(row => row.place !== row.name);
  const matches = offices.filter(row => canonicalSite(row.place) === canonicalSite(site));
  return (matches.find(row => plain(row.place) === plain(site)) ?? matches[0])?.name;
}
// The key a site's entries are stored under ("Jayant OC" → "Jayant").
export const storeSite = name => entrySites.find(row => canonicalSite(row.name) === canonicalSite(name) || row.site === name)?.site ?? name;

// The two vouchers of a transfer step. Returns { site, day, data } for each, or { missing } naming the account to add.
export function transferVoucher(doc, step) {
  const d = doc.data, sent = doc.result.dispatch, giver = d.toSite, receiver = d.fromSite;
  const outward = step === 'dispatch', branch = branchAccount(outward ? receiver : giver);
  if (!branch) return { missing: 'CMPL BRANCH OFFICE ' + String(outward ? receiver : giver).toUpperCase() };
  const qty = outward ? sent.qty : doc.result.receipt.qty, item = String(d.item || 'Diesel').replace(/^\s*\d+\s*·\s*/, '').toUpperCase();
  const amount = money(outward ? sent.value ?? sent.qty * sent.rate : doc.result.receipt.amount ?? qty * sent.rate);
  const lines = outward ? [{ side: 'Dr', account: branch, amount }, { side: 'Cr', account: inventoryAccount, amount }]
    : [{ side: 'Dr', account: inventoryAccount, amount }, { side: 'Cr', account: branch, amount }];
  const ref = outward ? sent.challanNo : doc.result.receipt.receiveNo;
  const narration = outward
    ? `Towards Inter Unit Transfer Out of ${item} to ${receiver} · Qty ${qty} L @ ${shown(sent.rate)} per LITER · Challan No. ${sent.challanNo} Dt ${dmy(sent.date)} by Vehicle ${sent.vehicleNo}`
    : `Towards Inter Unit Transfer In of ${item} from ${giver} · Qty ${qty} L @ ${shown(sent.rate)} per LITER · Challan No. ${sent.challanNo} Dt ${dmy(sent.date)} · Dispatched ${sent.qty} L`;
  return { site: storeSite(outward ? giver : receiver), day: outward ? sent.date : doc.result.receipt.day,
    data: { location: outward ? giver : receiver, voucherType: outward ? 'Sale' : 'Journal', autoRef: ref, narration, lines, transfer: doc.id },
    result: { voucherType: outward ? 'Sale' : 'Journal', location: outward ? giver : receiver, lines, total: amount, transfer: doc.id, approvals: [] } };
}
