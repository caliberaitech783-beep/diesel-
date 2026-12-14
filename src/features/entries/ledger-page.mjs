// Ledger report (Accounts & Billing): pick an account, a site and dates; see the opening balance, every voucher line with
// its running balance, and the closing balance. Voucher numbers open on a click or a double-click.
import { esc, option, page } from './entry-shell.mjs';
import { ledger, ledgerAccountNames } from './ledger.mjs';
import { voucherAccounts } from './voucher.mjs';
import { financialYear } from './dashboard-figures.mjs';

const shown = value => Math.abs(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const side = value => value ? shown(value) + (value > 0 ? ' Dr' : ' Cr') : '0.00';
// A credit balance is shown in red, so an account in credit stands out.
const balance = value => `<span${value < 0 ? ' class="is-cr"' : ''}>${esc(side(value))}</span>`;
const dayText = day => String(day ?? '').slice(0, 10).split('-').reverse().join('-');
const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '');

// vouchers: posted and draft vouchers of the sites this person may open; sites: [[value, name]].
export function ledgerPage(actor, vouchers, query, { sites, today }) {
  const site = query.site === 'all' || sites.some(([value]) => value === query.site) ? query.site : 'all';
  const from = isDay(query.from) ? query.from : financialYear(today).from, to = isDay(query.to) && query.to >= from ? query.to : today;
  const master = voucherAccounts(), used = ledgerAccountNames(vouchers);
  const names = [...new Map([...used, ...master.map(row => row.name)].map(name => [name.toUpperCase(), name])).values()].sort((a, b) => a.localeCompare(b));
  const account = String(query.account ?? '').trim(), known = master.find(row => row.name.toUpperCase() === account.toUpperCase());
  const chosen = site === 'all' ? vouchers : vouchers.filter(doc => doc.site === site);
  const book = account ? ledger(chosen, { account, from, to }) : null;
  const heading = `<div class="ws-heading dash-head"><h1>Ledger</h1><p>${account ? esc(account) + (known ? ' · ' + esc(known.code) + ' · ' + esc(known.group) : '') + ' · ' : ''}${esc(dayText(from))} to ${esc(dayText(to))} · ${esc(site === 'all' ? 'All sites' : sites.find(([value]) => value === site)?.[1] ?? site)}</p></div>`;
  const filter = `<form class="dash-filter ledger-filter" method="get" action="/entries/ledger">
    <label class="ledger-account"><span>Account</span><input name="account" list="ledger-accounts" value="${esc(account)}" placeholder="Type an account name or code" required autocomplete="off"></label>
    <datalist id="ledger-accounts">${names.map(name => { const row = master.find(item => item.name === name); return `<option value="${esc(name)}">${esc(row ? row.code + ' · ' + row.group : 'Used on vouchers')}</option>`; }).join('')}</datalist>
    <span class="dash-range"><input type="date" name="from" value="${esc(from)}" max="${esc(today)}" aria-label="From date"><span>to</span><input type="date" name="to" value="${esc(to)}" max="${esc(today)}" aria-label="To date"></span>
    <label class="dash-site"><span>Site</span><select name="site">${option('all', 'All sites', site === 'all')}${sites.map(([value, name]) => option(value, name, value === site)).join('')}</select></label>
    <button class="primary">Show ledger</button></form>`;
  if (!book) return page('Ledger', actor, 'ledger', '/entries/ledger', filter + '<p class="chart-empty ledger-empty">Choose an account to see its ledger.</p>', heading);
  const count = number => number + (number === 1 ? ' entry' : ' entries');
  const tiles = [['Opening Balance', side(book.opening), 'Before ' + dayText(from)], ['Total Debit', shown(book.debit), count(book.rows.filter(row => row.dr).length)],
    ['Total Credit', shown(book.credit), count(book.rows.filter(row => row.cr).length)], ['Closing Balance', side(book.closing), 'As on ' + dayText(to)]]
    .map(([label, value, note]) => `<div class="kpi"><span class="kpi-top"><span class="kpi-label">${esc(label)}</span></span><strong class="kpi-value">₹ ${esc(value)}</strong><span class="kpi-note">${esc(note)}</span></div>`).join('');
  const table = `<section class="dash-card span-3"><header><h2>Account entries</h2><p class="dash-note">Posted vouchers in date order · the balance after each line</p></header>
    <div class="scroll"><table class="dash-table ledger-table"><thead><tr><th>Date</th><th>Voucher No.</th><th>Type</th><th>Location</th><th>Auto Ref</th><th>Narration</th><th class="number">Debit (₹)</th><th class="number">Credit (₹)</th><th class="number">Balance (₹)</th></tr></thead>
    <tbody><tr class="ledger-edge"><td>${esc(dayText(from))}</td><td colspan="5">Opening balance</td><td></td><td></td><td class="number">${balance(book.opening)}</td></tr>
    ${book.rows.map(row => `<tr><td>${esc(dayText(row.day))}</td><td><a class="record-link" href="/entries/record/${esc(row.id)}">${esc(row.number)}</a></td><td>${esc(row.type ?? '')}</td><td>${esc(row.location ?? '')}</td>
      <td>${esc(row.autoRef)}</td><td class="ledger-narration" title="${esc(row.narration)}">${esc(row.narration)}</td><td class="number">${row.dr ? esc(shown(row.dr)) : ''}</td><td class="number">${row.cr ? esc(shown(row.cr)) : ''}</td><td class="number">${balance(row.balance)}</td></tr>`).join('')
      || '<tr><td colspan="9" class="chart-empty">No vouchers on this account in this period</td></tr>'}
    <tr class="ledger-edge"><td>${esc(dayText(to))}</td><td colspan="5">Closing balance</td><td class="number">${esc(shown(book.debit))}</td><td class="number">${esc(shown(book.credit))}</td><td class="number">${balance(book.closing)}</td></tr></tbody></table></div></section>`;
  return page('Ledger', actor, 'ledger', '/entries/ledger', `${filter}<div class="kpi-grid n4">${tiles}</div><div class="dash-grid">${table}</div>`, heading);
}
