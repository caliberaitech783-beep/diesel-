// Reports: every report as a card, laid out like the Workspace. Each card opens its report.
import { esc, page } from './entry-shell.mjs';
import { icons } from './workspace-map.mjs';
import { stockMovementDumpPath } from './stock-movement-dump.mjs';
import { paymentAdviceReportPath } from './payment-advice-report.mjs';

export const reportsPath = '/entries/reports';
export const reportList = [
  { category: 'Stock', id: 'stock', icon: 'stock', reports: [{ name: 'Stock Movement Dump', href: stockMovementDumpPath,
    about: 'Every movement in the stock book, with the voucher of each document. Downloads as Excel.' }] },
  { category: 'Accounts', id: 'accounts', icon: 'accounts', reports: [{ name: 'Payment Advice Report', href: paymentAdviceReportPath,
    about: 'Every payment advice by status: open, waiting for approval or Treasury, released and returned.' }] },
];

export function reportsPage(actor) {
  const count = reportList.reduce((sum, group) => sum + group.reports.length, 0);
  const card = report => `<div class="ws-card"><a class="ws-card-open" href="${esc(report.href)}" title="${esc(report.about)}">
    <span class="ws-icon">${icons.module}</span><span class="ws-text"><b>${esc(report.name)}</b><small>${esc(report.about)}</small></span></a></div>`;
  const heading = `<div class="ws-heading ws-heading-bar"><div class="ws-title"><h1>Reports</h1><p>${count} report${count === 1 ? '' : 's'} in ${reportList.length} area${reportList.length === 1 ? '' : 's'}</p></div></div>`;
  return page('Reports', actor, 'reports', reportsPath, `<div class="ws-board">${reportList.map(group => `<section class="ws-group cat-${group.id} ws-span-${Math.min(4, group.reports.length)}" id="cat-${group.id}">
    <h2><span class="ws-icon small">${icons[group.icon] ?? icons.module}</span>${esc(group.category)}</h2><div class="ws-cards">${group.reports.map(card).join('')}</div></section>`).join('')}</div>`, heading);
}
