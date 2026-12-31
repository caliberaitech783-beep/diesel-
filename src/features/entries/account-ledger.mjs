// Account Ledger (Reports): one account — or every ledger of the same party — between two dates, optionally for one
// location. B/F opening, then each voucher line with the account on the other side, the voucher and party bill number,
// Dr / Cr amount, the running Dr / Cr balance and the narration; totals excluding and including the opening.
import { multiSelect, picks, pickWords } from '../diesel-reports/report-choices.mjs';
import { page } from './entry-shell.mjs';
import { voucherLines, voucherAccounts } from './voucher.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { accountVendor } from './account-vendors.mjs';
import { ledgerAccountNames } from './ledger.mjs';
import { financialYear } from './dashboard-figures.mjs';

export const accountLedgerPath = '/entries/account-ledger';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const upper = value => String(value ?? '').trim().toUpperCase();
const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '');
const figure = value => value ? Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
const dmy = day => /^\d{4}-\d{2}-\d{2}/.test(day ?? '') ? day.slice(8, 10) + '-' + day.slice(5, 7) + '-' + day.slice(2, 4) : '';

// Every account to pick from: the Account Master, then names used on vouchers, with code, group and GSTIN.
export function ledgerAccounts(vouchers, master = voucherAccounts()) {
  const rows = new Map(master.map(row => [upper(row.name), { ...row, gstin: accountVendor(row.name)?.gstin ?? '' }]));
  for (const name of ledgerAccountNames(vouchers)) if (!rows.has(upper(name))) rows.set(upper(name), { name, code: '', group: '', gstin: '' });
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
}
const label = row => row ? row.name + (row.group ? ' ( ' + row.group + ' )' : '') + (row.code ? ' ( ' + row.code + ' )' : '') : '';

// The ledger. accounts: the names it covers (one, or all with the party's GSTIN); docs: every record, for party bill numbers.
export function accountLedger(vouchers, { accounts, from, to, location = [] }, { docs = [], directory = [] } = {}) {
  const names = new Set(accounts.map(upper)), byNumber = new Map(docs.map(doc => [upper(formatIndentNumber(doc.number)), doc]));
  const known = new Map(directory.map(row => [upper(row.name), row]));
  const posted = vouchers.filter(doc => ['E21', 'E24'].includes(doc.type) && doc.status === 'Posted')
    .toSorted((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.created ?? '').localeCompare(String(b.created ?? '')));
  const places = new Set(picks(location).map(upper));
  let opening = 0;
  const rows = [];
  for (const doc of posted) {
    const lines = voucherLines(doc.data?.lines), place = String(doc.data?.location ?? doc.site ?? '');
    for (const line of lines) {
      if (!names.has(upper(line.account))) continue;
      const where = line.location || place;
      if (places.size && !places.has(upper(where))) continue;
      const dr = line.side === 'Dr' ? money(line.amount) : 0, cr = line.side === 'Cr' ? money(line.amount) : 0;
      if (doc.day < from) { opening = money(opening + dr - cr); continue; }
      if (doc.day > to) continue;
      // The account on the other side: the largest line on the opposite side that is not this party's own ledger.
      const other = lines.filter(row => row.side !== line.side && !names.has(upper(row.account))).toSorted((a, b) => b.amount - a.amount)[0];
      const source = byNumber.get(upper(formatIndentNumber(doc.data?.autoRef ?? '')));
      const bill = source?.data?.billNo ?? source?.data?.invoiceNo ?? source?.data?.refDocNo ?? '';
      const contra = other ? known.get(upper(other.account)) ?? { name: other.account, code: '' } : null;
      rows.push({ id: doc.id, day: doc.day, location: where, account: contra ? contra.name + (contra.code ? ' ( ' + contra.code + ' )' : '') : '',
        ledger: line.account, voucher: formatIndentNumber(doc.number), bill: String(bill || ''), narration: String(doc.data?.narration ?? ''),
        detail: lines.map(row => ({ side: row.side, account: row.account, amount: row.amount })), dr, cr });
    }
  }
  let balance = opening, debit = 0, credit = 0;
  for (const row of rows) { balance = money(balance + row.dr - row.cr); row.balance = balance; debit = money(debit + row.dr); credit = money(credit + row.cr); }
  return { opening, rows, debit, credit, closing: money(opening + debit - credit) };
}

// Dr and Cr cells for a signed figure: a debit balance is positive.
const sides = value => value > 0 ? [figure(value), ''] : value < 0 ? ['', figure(-value)] : ['', ''];

export function accountLedgerPage(actor, vouchers, query, { today, docs = [], locations = [] } = {}) {
  const from = isDay(query.from) ? query.from : financialYear(today).from, to = isDay(query.to) && query.to >= from ? query.to : today;
  const directory = ledgerAccounts(vouchers), asked = picks(query.account), every = asked.includes('*');
  // One account, several, or every account (*). The code and GSTIN show for one alone.
  const several = every ? directory : [...new Set(asked.map(account => directory.find(row => upper(row.name) === upper(account) || (row.code && upper(row.code) === upper(account)))).filter(Boolean))];
  const chosen = several[0], single = several.length === 1 ? chosen : null, title = single ? label(single) : every ? 'All accounts' : several.length + ' accounts: ' + pickWords(several.map(row => row.name));
  const location = query.forLocation === '1' ? picks(query.location) : [];
  const group = query.group === '1', noNarration = query.noNarration === '1', detail = query.detail === '1';
  const shown = String(query.show ?? '') === '1' && Boolean(chosen);
  // Group Of Party Ledger: every ledger of the same party, known by its GSTIN.
  const covered = !chosen ? [] : group ? directory.filter(row => several.includes(row) || (row.gstin && several.some(one => one.gstin === row.gstin))).map(row => row.name) : several.map(row => row.name);
  const book = shown ? accountLedger(vouchers, { accounts: covered, from, to, location }, { docs, directory }) : null;
  const check = (name, text, on) => `<label class="al-check"><input type="checkbox" name="${name}" value="1"${on ? ' checked' : ''}> ${text}</label>`;
  const heading = `<header class="smd-head"><div><p class="smd-eyebrow">Reports · Accounts</p><h1>Account Ledger</h1>
    <p class="smd-sub">Opening, every voucher with its running Dr / Cr balance, and the totals of an account or of every ledger of a party.</p></div>
    <div class="al-tools"><button type="button" class="smd-btn" id="al-print"${book ? '' : ' disabled'}>Print</button><button type="button" class="smd-btn smd-primary" id="al-excel"${book ? '' : ' disabled'}>Download Excel</button></div></header>`;
  const filter = `<form class="smd-panel smd-filters al-filters" method="get" action="${accountLedgerPath}">
    <div class="al-grid">
      <label><span>From Date</span><input type="date" name="from" value="${esc(from)}"></label>
      <label><span>To Date</span><input type="date" name="to" value="${esc(to)}"></label>
      <label class="al-wide"><span>Account</span>${multiSelect('account', directory.map(row => [row.name, label(row)]), every ? ['*'] : several.map(row => row.name), { placeholder: 'Type an account name or code', all: '*', required: true })}</label>
      <label><span>A/C Code</span><input type="text" value="${esc(single?.code ?? '')}" readonly tabindex="-1"></label>
      <label class="al-wide"><span>${check('forLocation', 'For Location', query.forLocation === '1')}</span>${multiSelect('location', locations, location, { placeholder: 'All locations · type to search' })}</label>
      <label><span>GSTIN No</span><input type="text" value="${esc(single?.gstin ?? '')}" readonly tabindex="-1"></label>
    </div>
    <div class="al-row">${check('group', 'Group Of Party Ledger', group)}${check('noNarration', 'Print Without Narration', noNarration)}${check('detail', 'Print Dr Cr Detail', detail)}
      <span class="al-push"></span><button type="submit" class="smd-btn smd-primary" name="show" value="1">Refresh</button><a class="smd-btn" href="${accountLedgerPath}">Clear</a></div></form>`;
  if (!book) return page('Account Ledger', actor, 'account-ledger', accountLedgerPath, `<div class="smd al" id="al">${filter}
    <section class="smd-panel smd-waiting"><p class="smd-empty">${String(query.show ?? '') === '1' && !chosen ? 'Choose an account from the list, then press Refresh.' : 'Choose the account and dates, then press Refresh.'}</p></section></div>`, heading);
  const [obDr, obCr] = book.opening > 0 ? [figure(book.opening), ''] : [ '', figure(-book.opening)];
  const line = (row, index) => {
    const [bDr, bCr] = sides(row.balance);
    const extra = [!noNarration && row.narration ? `<div class="al-narr">${esc(row.narration)}</div>` : '',
      detail ? `<div class="al-detail">${row.detail.map(d => `<span>${esc(d.side)} ${esc(d.account)} · ${esc(figure(d.amount))}</span>`).join('')}</div>` : ''].join('');
    return `<tbody class="al-entry" data-index="${index}" data-href="/entries/record/${esc(row.id)}" tabindex="0" title="Double-click to open the voucher and its history">
      <tr><td>${esc(dmy(row.day))}</td><td>${esc(row.location)}</td><td>${esc(row.account)}${covered.length > 1 ? `<small class="al-ledger">${esc(row.ledger)}</small>` : ''}</td>
      <td><a href="/entries/record/${esc(row.id)}">${esc(row.voucher)}</a>${row.bill ? `<small>Bill ${esc(row.bill)}</small>` : ''}</td>
      <td class="r">${esc(figure(row.dr))}</td><td class="r">${esc(figure(row.cr))}</td><td class="r">${esc(bDr)}</td><td class="r">${esc(bCr)}</td></tr>
      ${extra ? `<tr class="al-sub"><td></td><td></td><td colspan="2">${extra}</td><td></td><td></td><td></td><td></td></tr>` : ''}</tbody>`;
  };
  const [cDr, cCr] = sides(book.closing);
  const table = `<section class="smd-panel"><div class="smd-panel-head"><h2>${esc(title)}${group && covered.length > several.length ? ' · ' + covered.length + ' ledgers of ' + (single ? 'this party' : 'these parties') : ''}</h2>
    <div class="al-pager"><button type="button" class="smd-btn" data-page="first" title="First page">|&lt;</button><button type="button" class="smd-btn" data-page="prev" title="Page Up">Page Up</button>
    <span id="al-page"></span><button type="button" class="smd-btn" data-page="next" title="Page Down">Page Down</button><button type="button" class="smd-btn" data-page="last" title="Last page">&gt;|</button></div></div>
    <div class="smd-wrap"><table class="smd-table al-table"><thead><tr><th rowspan="2">Date</th><th rowspan="2">Location</th><th rowspan="2">Account</th><th rowspan="2">Voucher No. / Party Bill No</th>
      <th colspan="2" class="c">Amount</th><th colspan="2" class="c">Balance</th></tr><tr><th class="r">Dr</th><th class="r">Cr</th><th class="r">Dr</th><th class="r">Cr</th></tr></thead>
    <tbody class="al-bf"><tr><td>${esc(dmy(from))}</td><td></td><td>B/F</td><td></td><td class="r">${esc(obDr)}</td><td class="r">${esc(obCr)}</td><td class="r">${esc(obDr)}</td><td class="r">${esc(obCr)}</td></tr></tbody>
    ${book.rows.map(line).join('') || '<tbody><tr><td colspan="8" class="smd-empty">No voucher on this account between these dates.</td></tr></tbody>'}
    <tfoot><tr><th></th><th></th><th>Total (Excluding Opening)</th><th></th><th class="r">${esc(figure(book.debit))}</th><th class="r">${esc(figure(book.credit))}</th><th></th><th></th></tr>
      <tr><th></th><th></th><th>Total (Including Opening)</th><th></th><th class="r">${esc(figure(Math.max(book.opening, 0) + book.debit))}</th><th class="r">${esc(figure(Math.max(-book.opening, 0) + book.credit))}</th>
      <th class="r">${esc(cDr)}</th><th class="r">${esc(cCr)}</th></tr></tfoot></table></div>
    <p class="al-note">${book.rows.length} voucher line${book.rows.length === 1 ? '' : 's'} · Double-click a line (or press Enter on it) to open the voucher with its history · Page Up / Page Down move a page.</p></section>`;
  const data = { title, from, to, location: location.join(', '), opening: book.opening, closing: book.closing, debit: book.debit, credit: book.credit,
    rows: book.rows.map(row => ({ day: row.day, location: row.location, account: row.account, voucher: row.voucher, bill: row.bill, dr: row.dr, cr: row.cr, balance: row.balance, narration: noNarration ? '' : row.narration })) };
  return page('Account Ledger', actor, 'account-ledger', accountLedgerPath, `<div class="smd al" id="al">${filter}${table}<script type="application/json" id="al-data">${json(data)}</script></div>`, heading);
}
