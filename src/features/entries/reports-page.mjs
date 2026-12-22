// Reports: every report as a card, laid out like the Workspace. Each card opens its report.
import { esc, page } from './entry-shell.mjs';
import { icons } from './workspace-map.mjs';
import { stockMovementDumpPath } from './stock-movement-dump.mjs';
import { paymentAdviceReportPath } from './payment-advice-report.mjs';

export const reportsPath = '/entries/reports';
export const reportList = [
  { category: 'Stock', id: 'stock', icon: 'stock', reports: [{ name: 'Stock Movement Dump', href: stockMovementDumpPath,
    about: 'Every movement in the stock book, with the voucher of each document. Downloads as Excel.' }] },
  { category: 'Accounts', id: 'accounts', icon: 'accounts', reports: [{ name: 'Account Ledger', href: '/entries/account-ledger',
    about: 'Opening, every voucher with its running Dr / Cr balance, and the totals of an account or a party.' }, { name: 'Payment Advice Report', href: paymentAdviceReportPath,
    about: 'Every payment advice by status: open, waiting for approval or Treasury, released and returned.' }] },
];

export function reportsPage(actor) {
  const count = reportList.reduce((sum, group) => sum + group.reports.length, 0);
  const card = (group, report) => `<a class="rp-card cat-${esc(group.id)}" href="${esc(report.href)}">
    <span class="ws-icon">${icons[group.icon] ?? icons.module}</span><span class="rp-text"><small>${esc(group.category)}</small><b>${esc(report.name)}</b><span>${esc(report.about)}</span></span><span class="rp-open" aria-hidden="true">→</span></a>`;
  const heading = `<header class="smd-head"><div><p class="smd-eyebrow">Diesel · Reports</p><h1>Reports</h1>
    <p class="smd-sub">${count} report${count === 1 ? '' : 's'} in ${reportList.length} area${reportList.length === 1 ? '' : 's'}. Open a report, choose the filters and press Show report.</p></div></header>`;
  return page('Reports', actor, 'reports', reportsPath, `<div class="rp-grid">${reportList.flatMap(group => group.reports.map(report => card(group, report))).join('')}</div>`, heading);
}
