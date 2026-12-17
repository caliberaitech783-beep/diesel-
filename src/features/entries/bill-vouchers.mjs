// The vouchers of a passed Purchase Bill, posted by Pulse on the bill's pass date (as in the ERP's purchase voucher):
//  1. Purchase voucher (Journal):
//       Supplier                 Cr  P.B. amount (the bill total after its round off)
//       GR/IR ACCOUNT COST       Dr  what the GRN's voucher credited to GR/IR, so the GRN's GR/IR clears
//       PRICE DIFFERENCE A/C     Dr/Cr  the bill before round off less that GR/IR amount (Dr when the bill is higher)
//       ROUND OFF ACCOUNT        Dr/Cr  the bill's round off (Dr when rounded up)
//     and, when TDS is deducted, on the same voucher:
//       Supplier Dr, the TDS payable account Cr, the TDS amount.
// The supplier's ledger then holds the net payable of the bill. Freight is not part of the supplier's bill: GR/IR ACCOUNT
// FREIGHT is cleared by the transporter's freight bill.
import { branchAccount, storeSite } from './branch-vouchers.mjs';
import { entrySites } from './entry-sites.mjs';
import { grirCostAccount, grnVoucher } from './grn-voucher.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { voucherAccounts } from './voucher.mjs';
import { locationName } from './site-locations.mjs';

export const priceDifferenceAccount = 'PRICE DIFFERENCE A/C', roundOffAccount = 'ROUND OFF ACCOUNT';
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const dmy = day => String(day ?? '').slice(0, 10).split('-').reverse().join('-');
const qty3 = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3, useGrouping: false });
const rate2 = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });

// The Account Master's TDS payable account for the bill's TDS nature: "TDS ON PURCHASE · 194Q" → TDS 194Q PURCHASE OF GOODS PAYABLE.
export function tdsAccount(nature, accounts = voucherAccounts()) {
  const section = String(nature ?? '').toUpperCase().match(/\b19\d[A-Z]{0,2}\b/)?.[0];
  if (!section) return undefined;
  const found = accounts.find(row => /\bTDS\b/i.test(row.name) && row.name.toUpperCase().includes(section) && /PAYABLE/i.test(row.name));
  return found?.name ?? (section === '194Q' ? 'TDS 194Q PURCHASE OF GOODS PAYABLE' : 'TDS ' + section + ' PAYABLE');
}

// What a GRN put into GR/IR ACCOUNT COST: from its posted voucher, or worked out the same way when it has none.
export function grirAmount(grn, vouchers = []) {
  const posted = vouchers.find(row => row.type === 'E21' && row.status === 'Posted' && row.data?.grn === grn.id && !row.data?.bill);
  const grirLine = lines => (Array.isArray(lines) ? lines : []).find(row => row.account === grirCostAccount && row.side === 'Cr');
  const line = grirLine(posted?.data?.lines) ?? grirLine(grnVoucher(grn).data?.lines);
  return line ? money(line.amount) : undefined;
}

// bill: a passed Purchase Bill (Purchase Bill & Pass form). Returns { purchase } — one voucher { site, day, data, result } —
// or { missing } saying why no voucher can be made.
export function billVouchers(bill, grn, vouchers = []) {
  const d = bill.data ?? {}, r = bill.result ?? {};
  const supplier = d.party ?? r.supplier, pb = money(r.pbAmount), roundOff = money(r.roundOff ?? 0);
  if (!supplier) return { missing: 'the bill has no party' };
  if (!(pb > 0)) return { missing: 'the bill has no P.B. amount' };
  if (!grn) return { missing: 'the bill’s GRN was not found' };
  const grir = grirAmount(grn, vouchers);
  if (!(grir > 0)) return { missing: 'the GRN ' + formatIndentNumber(grn.number || '') + ' has no diesel value in GR/IR' };
  const exact = money(pb - roundOff), difference = money(exact - grir);
  const lines = [{ side: 'Cr', account: supplier, amount: pb }, { side: 'Dr', account: grirCostAccount, amount: grir },
    ...(difference ? [{ side: difference > 0 ? 'Dr' : 'Cr', account: priceDifferenceAccount, amount: Math.abs(difference) }] : []),
    ...(roundOff ? [{ side: roundOff > 0 ? 'Dr' : 'Cr', account: roundOffAccount, amount: Math.abs(roundOff) }] : [])];
  const site = storeSite(bill.site), location = d.location ?? r.location ?? bill.site, day = d.passDate || bill.day;
  const litres = Number(r.challanQty ?? r.passLitres ?? 0), rate = litres ? Number(r.materialTotal) / litres : 0;
  const item = String(grn.data?.materials?.[0]?.material ?? 'DIESEL (HSD BS VI)').replace(/^\s*\d+\s*·\s*/, '').toUpperCase();
  const narration = 'Being the Amt credited towards purchase of ' + item + (litres ? ' for Qty ' + qty3(litres) + ' @ ' + rate2(rate) + ' per LITER' : '')
    + ' as per Bill No. ' + d.bill + ' Dt ' + dmy(d.billDate) + ' · Purchase Bill ' + formatIndentNumber(bill.number || '') + ' · GRN ' + formatIndentNumber(grn.number || '');
  const made = (data, total) => ({ site, day, data: { location, voucherType: 'Journal', ...data }, result: { voucherType: 'Journal', location, lines: data.lines, total, bill: bill.id, approvals: [] } });
  const total = rows => money(rows.filter(row => row.side === 'Dr').reduce((sum, row) => sum + row.amount, 0));
  const one = (rows, note = '') => made({ autoRef: formatIndentNumber(bill.number || ''), narration: narration + note, lines: rows, bill: bill.id }, total(rows));
  // TDS goes on the same voucher, after the purchase lines: Supplier Dr, the TDS payable account Cr, the TDS amount.
  const deducted = money(r.tds ?? 0);
  if (!(deducted > 0)) return { purchase: one(lines) };
  const account = tdsAccount(d.tdsNature);
  if (!account) return { purchase: one(lines), tdsMissing: 'the TDS nature ' + d.tdsNature + ' names no TDS section' };
  const withTds = [...lines, { side: 'Dr', account: supplier, amount: deducted }, { side: 'Cr', account, amount: deducted }];
  return { purchase: one(withTds, ' · Being amount debited towards TDS ₹ ' + rate2(deducted) + ' on Bill No ' + d.bill) };
}

// The TDS of an advance Payment Advice, posted by Pulse when Treasury confirms the payment, as a Journal voucher:
//   Supplier Dr TDS · the TDS payable account Cr TDS (TDS 194Q, to the nearest rupee, on the advance's Basic amount for TDS).
// The bank payment itself is booked from the bank statement; this voucher puts the TDS deducted on the advance in the books.
export function advanceTdsVoucher(advice, accounts = voucherAccounts()) {
  const r = advice.result ?? {}, tds = money(r.tds ?? 0), supplier = r.supplier ?? advice.data?.party;
  if (!r.tdsAdvance || !(tds > 0) || !supplier) return null;
  const account = tdsAccount(advice.data?.tdsNature || 'TDS ON PURCHASE 194Q', accounts) ?? 'TDS 194Q PURCHASE OF GOODS PAYABLE';
  const lines = [{ side: 'Dr', account: supplier, amount: tds }, { side: 'Cr', account, amount: tds }];
  const site = storeSite(advice.site), location = advice.data?.location ?? advice.site, number = formatIndentNumber(advice.number || '');
  const narration = 'Being TDS deducted on advance payment ' + number + ' on basic ₹ ' + rate2(r.tdsBasic ?? r.tdsBase ?? 0) + (r.utr ? ' · UTR ' + r.utr : '');
  return { site, day: r.paymentDate ?? advice.day, data: { location, voucherType: 'Journal', autoRef: number, narration, lines, paymentAdvice: advice.id },
    result: { voucherType: 'Journal', location, lines, total: tds, paymentAdvice: advice.id, approvals: [] } };
}

// The bank payment of a Payment Advice, posted by Pulse when Treasury confirms the UTR, as ONE Payment voucher, however
// many bills, orders or sites it pays, at the location the payment was released from (the advice's location):
//   Supplier Dr gross · TDS payable Cr TDS (with surcharge and cess) · BANK CHARGES Dr charges · the paying bank Cr.
export function paymentVouchers(advice, accounts = voucherAccounts()) {
  const r = advice.result ?? {}, supplier = r.supplier ?? advice.data?.party, bank = String(r.paymentBank ?? advice.data?.bank ?? '').trim();
  const net = money(r.net ?? r.amount ?? 0), charges = money(r.bankCharges ?? 0);
  if (!supplier || !bank || !(net > 0)) return [];
  const chargeAccount = accounts.find(row => /bank charge/i.test(row.name))?.name ?? 'BANK CHARGES';
  const held = money(Number(r.tds ?? 0) + Number(r.surcharge ?? 0) + Number(r.cess ?? 0));
  const tdsPayable = tdsAccount(advice.data?.tdsNature || 'TDS ON PURCHASE 194Q', accounts) ?? 'TDS 194Q PURCHASE OF GOODS PAYABLE';
  const location = advice.data?.location ?? locationName(advice.site) ?? advice.site, number = formatIndentNumber(advice.number || '');
  // Branch accounting, as on an Inter Unit Transfer: a bill or order of another site paid from this one is booked in
  // both sites' books on this same voucher. In the vendor's site: Supplier Dr · the paying site's branch office Cr; in
  // the paying site: the vendor site's branch office Dr. Each line names the site it belongs to.
  const siteName = site => entrySites.find(row => row.site === site || row.name === site)?.name ?? site;
  const payingSite = advice.site, payingName = siteName(payingSite), bySite = new Map();
  for (const row of r.allocations ?? []) { const site = row.site ?? payingSite; bySite.set(site, money((bySite.get(site) ?? 0) + Number(row.amount))); }
  const others = [...bySite].filter(([site, amount]) => site !== payingSite && amount > 0);
  const payingBranch = branchAccount(payingName, accounts), branchOf = site => branchAccount(siteName(site), accounts);
  const branched = others.length > 0 && payingBranch && others.every(([site]) => branchOf(site));
  const at = site => branched ? { location: siteName(site) } : {};
  const ownGross = money(net + held - (branched ? others.reduce((sum, [, amount]) => sum + amount, 0) : 0));
  const lines = [...(ownGross > 0 ? [{ side: 'Dr', account: supplier, amount: ownGross, ...at(payingSite) }] : []),
    ...(branched ? others.flatMap(([site, amount]) => [{ side: 'Dr', account: supplier, amount, ...at(site) }, { side: 'Cr', account: payingBranch, amount, ...at(site) },
      { side: 'Dr', account: branchOf(site), amount, ...at(payingSite) }]) : []),
    ...(charges > 0 ? [{ side: 'Dr', account: chargeAccount, amount: charges, ...at(payingSite) }] : []),
    ...(held > 0 ? [{ side: 'Cr', account: tdsPayable, amount: held, tds: true, ...at(payingSite) }] : []),
    { side: 'Cr', account: bank, amount: money(net + charges), bank: true, ...at(payingSite) }];
  // Being payment made to <vendor> vide <advice no.> · dated on <voucher date dd/mm/yyyy> <mode> UTR <utr>
  const voucherDay = r.paymentDate ?? advice.day, dated = String(voucherDay ?? '').slice(0, 10).split('-').reverse().join('/');
  const narration = 'Being payment made to ' + supplier + ' vide ' + number + (dated ? ' · dated on ' + dated : '') + (r.paymentMode ? ' ' + r.paymentMode : '') + (r.utr ? ' UTR ' + r.utr : '')
    + (charges > 0 ? ' · bank charges ₹ ' + rate2(charges) : '');
  return [{ site: storeSite(advice.site), day: voucherDay, data: { location, voucherType: 'Payment', bank, mode: r.paymentMode ?? '', autoRef: number, narration, lines, paymentAdvice: advice.id,
      ...(r.utr ? { instrumentNo: r.utr } : {}), ...(r.paymentDate ? { instrumentDate: r.paymentDate } : {}) },
    result: { voucherType: 'Payment', location, bank, lines, total: money(lines.filter(line => line.side === 'Dr').reduce((sum, line) => sum + line.amount, 0)), paymentAdvice: advice.id, approvals: [],
      ...(others.length && !branched ? { branchMissing: 'No CMPL BRANCH OFFICE account in the Account Master for ' + [payingName, ...others.map(([site]) => siteName(site))].join(' / ') } : {}) } }];
}
export const paymentVoucher = (advice, accounts) => paymentVouchers(advice, accounts)[0] ?? null;
