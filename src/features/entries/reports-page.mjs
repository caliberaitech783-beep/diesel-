// Reports: every report as a card, laid out like the Workspace. Each card opens its report.
import { esc, page } from './entry-shell.mjs';
import { icons } from './workspace-map.mjs';
import { stockMovementDumpPath } from './stock-movement-dump.mjs';
import { paymentAdviceReportPath } from './payment-advice-report.mjs';
import { activityReport } from '../activity-log/activity-report.mjs';
import { reportAreas, reportPath, reports } from '../diesel-reports/report-catalog.mjs';

export const reportsPath = '/entries/reports';
// The three reports with a page of their own, then those of diesel-reports/, by area.
const own = {
  stock: [{ name: 'Stock Movement Dump', href: stockMovementDumpPath, about: 'Every movement in the stock book, with the voucher of each document. Downloads as Excel.' }],
  accounts: [{ name: 'Account Ledger', href: '/entries/account-ledger', about: 'Opening, every voucher with its running Dr / Cr balance, and the totals of an account or a party.' },
    { name: 'Payment Advice Report', href: paymentAdviceReportPath, about: 'Every payment advice by status: open, waiting for approval or Treasury, released and returned.' }],
};
// For Diesel administrators only.
const audit = [{ name: activityReport.name, href: reportPath(activityReport.id), about: activityReport.about, adminOnly: true },
  { name: 'Deleted Entries', href: '/entries/deleted-entries', about: 'A full copy of every deleted entry, who deleted it and why, with Restore. Shows the last backup.', adminOnly: true }];
const everyReport = Object.entries(reportAreas).map(([id, [category, icon]]) => ({ category, id, icon,
  reports: [...(own[id] ?? []), ...(id === 'control' ? audit : []), ...reports.filter(report => report.area === id).map(report => ({ name: report.name, href: reportPath(report.id), about: report.about }))] }));

export function reportsPage(actor) {
  const reportList = everyReport.map(group => ({ ...group, reports: group.reports.filter(report => !report.adminOnly || actor.admin === true) }));
  const count = reportList.reduce((sum, group) => sum + group.reports.length, 0);
  const card = (group, report) => `<a class="rp-card cat-${esc(group.id)}" data-area="${esc(group.id)}" href="${esc(report.href)}">
    <span class="ws-icon">${icons[group.icon] ?? icons.module}</span><span class="rp-text"><small>${esc(group.category)}</small><b>${esc(report.name)}</b><span>${esc(report.about)}</span></span><span class="rp-open" aria-hidden="true">→</span></a>`;
  const heading = `<header class="smd-head"><div><p class="smd-eyebrow">Diesel · Reports</p><h1>Reports</h1>
    <p class="smd-sub">${count} report${count === 1 ? '' : 's'} in ${reportList.length} area${reportList.length === 1 ? '' : 's'}. Open a report, choose the filters and press Show report.</p></div></header>`;
  return page('Reports', actor, 'reports', reportsPath, `<div class="rp-bar"><input type="search" id="rp-search" placeholder="Search reports" aria-label="Search reports"><div class="rp-chips"><button type="button" data-area="" aria-pressed="true">All</button>${reportList.map(group => `<button type="button" data-area="${esc(group.id)}" aria-pressed="false">${esc(group.category)}</button>`).join('')}</div></div>
  <div class="rp-grid">${reportList.flatMap(group => group.reports.map(report => card(group, report))).join('')}</div>`, heading);
}
export { everyReport as reportList };
