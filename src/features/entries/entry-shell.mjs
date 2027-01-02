import { treasuryOnly, waitingPath } from '../payment-advice/treasury-people.mjs';
import { themeHead, themeToggle } from '../theme/theme-toggle.mjs';
import release from '../../../package.json' with { type: 'json' };
import { byId } from './catalog.mjs';
import { entrySites } from './entry-sites.mjs';
import { indentSiteForm } from './indent-fields.mjs';
import { categories, categoryOf, icons, menuEntries, workspaceFor } from './workspace-map.mjs';
import { listedMasters as masters } from '../masters/catalog.mjs';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);
export const option = (value, label, selected) =>
  `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;
const groups = ['Buy', 'Receive', 'Store and issue', 'Money', 'Control'];
const sections = { workspace: 'Workspace', dashboard: 'Dashboard', 'stock-statement': 'Stock Statement', 'inventory-opening': 'Inventory opening', 'stock-movement-dump': 'Stock Movement Dump', reports: 'Reports', 'diesel-report': 'Report', 'deleted-entries': 'Deleted Entries', 'payment-advice-report': 'Payment Advice Report', 'account-ledger': 'Account Ledger', ledger: 'Ledger', approvals: 'My approvals', alerts: 'My alerts', home: 'My work',
  'opening-stock': 'Opening stock' };

// The page path, as the Diesel Department prototype shows it: Home › Diesel Workspace › BUY › Purchase Order.
// Each step but the last links to its page; Back falls back to the step before this page when there is no earlier page.
export function crumbs(active, back, title = '') {
  const path = String(back ?? ''), steps = [['Home', '/entries/dashboard']];
  const workspace = ['Diesel Workspace', '/entries/workspace'];
  if (active === 'dashboard') steps.push(['Dashboard']);
  else if (active === 'workspace') steps.push(['Diesel Workspace']);
  else if (byId[active]) {
    const register = '/entries/type/' + active;
    // Home › Diesel Workspace › module: the Workspace group (BUY, RECEIVE …) is not a step of its own.
    steps.push(workspace);
    if (path.startsWith('/entries/record/') || path.startsWith('/entries/new/')) steps.push([byId[active].name, register], [path.startsWith('/entries/new/') ? 'New entry' : 'Saved record']);
    else steps.push([byId[active].name]);
  } else if (active === 'stock-statement') steps.push(workspace, ['Stock Statement']);
  else if (active === 'inventory-opening') steps.push(workspace, ['Inventory opening']);
  else if (active === 'stock-movement-dump') steps.push(['Reports', '/entries/reports'], ['Stock Movement Dump']);
  else if (active === 'reports') steps.push(['Reports']);
  else if (active === 'payment-advice-report') steps.push(['Reports', '/entries/reports'], ['Payment Advice Report']);
  else if (active === 'diesel-report') steps.push(['Reports', '/entries/reports'], [title || 'Report']);
  else if (active === 'deleted-entries') steps.push(['Reports', '/entries/reports'], ['Deleted Entries']);
  else if (active === 'account-ledger') steps.push(['Reports', '/entries/reports'], ['Account Ledger']);
  else if (active === 'ledger') steps.push(workspace, ['Ledger']);
  else if (active) steps.push([sections[active] ?? active]);
  return steps;
}

// Everything the search box can open: pages, the entries on this person's menu, and the masters.
function searchItems(actor, active) {
  const pages = [['Dashboard', '/entries/dashboard', 'Home'], ['Workspace', '/entries/workspace', 'Home'], ['All entries', '/entries', 'Entry'],
    ['My work', '/entries/home', 'Entry'], ['My approvals', '/entries/approvals', 'Entry'], ['My alerts', '/entries/alerts', 'Entry']]
    // The indent screen keeps approvals off the page, as its menu does.
    .filter(([name]) => active !== 'E1' || name !== 'My approvals');
  const modules = workspaceFor(actor).flatMap(category => category.modules.map(module => [module.name, module.href, 'Workspace · ' + category.name]));
  const masterData = actor.canOpenMasters === false ? [] : [['Master Data', '/master-data', 'Home'],
    ...masters.filter(({ slug }) => slug !== 'location-master').map(({ name, slug }) => [name, '/master-data?master=' + slug, 'Master Data']),
    ['Employee Master (HR)', '/hr-employee-master', 'Master Data']];
  return [...pages, ...modules, ...masterData];
}
const searchDialog = (actor, active) => `<dialog id="global-search" aria-label="Search modules"><form method="dialog"><label class="search-box">${icons.search}<input type="search" id="global-search-input" placeholder="Search a document number, vehicle, supplier, module or master" autocomplete="off" aria-controls="global-search-results"></label></form>
    <ul id="global-search-results">${searchItems(actor, active).map(([name, href, where]) => `<li><a href="${esc(href)}"><b>${esc(name)}</b><small>${esc(where)}</small></a></li>`).join('')}</ul>
    <p id="global-search-empty" hidden>Nothing matches that search.</p></dialog>`;

function navigation(active, actor) {
  const { canOpenMasters, siteEntryTypes:types, hosted } = actor;
  const visible = menuEntries(actor, active);
  // A person who works every entry (the shared workspace) gets the short menu: the entries themselves are the cards in
  // Diesel Workspace. A person with an assigned role or a site stock workspace keeps the full list of their own entries.
  const simple = !types && !actor.assignments, masters = canOpenMasters !== false;
  const shortMenu = `<a class="nav-main" href="/entries" ${active ? '' : 'aria-current="page"'}>${icons.module}All entries</a>
    <a class="nav-main" href="/entries/inventory-opening" ${active === 'inventory-opening' ? 'aria-current="page"' : ''}>${icons.stock}Inventory opening</a>
    ${masters ? `<a class="nav-main" href="/master-data">${icons.masters}Master Data</a>` : ''}
    ${masters && hosted ? `<a class="nav-main" href="/master-insights">${icons.control}Data overview</a>` : ''}
    <a class="nav-main" href="/entries/reports" ${['reports', 'diesel-report', 'stock-movement-dump', 'payment-advice-report', 'account-ledger', 'deleted-entries'].includes(active) ? 'aria-current="page"' : ''}>${icons.stock}Reports</a>
    ${masters && hosted ? `
    <p class="rail-label">Approvers &amp; Telegram</p><a class="nav-home" href="/indent-approvers">Indent approvers</a><a class="nav-home" href="/po-approvers">PO approvers</a><a class="nav-home" href="/payment-approvers">Payment approvers</a><a class="nav-home" href="/grn-approvers">GRN approvers</a><a class="nav-home" href="/iut-approvers">IUT approvers</a><a class="nav-home" href="/summary-recipients">Summary recipients</a><a class="nav-home" href="/payment-groups">Payment groups</a>` : ''}`;
  const fullMenu = `${masters ? `<a class="nav-main" href="/master-data">${icons.masters}Master Data</a>` : ''}
    <p class="rail-label">Entry</p>
    <a class="nav-home" href="/entries" ${active ? '' : 'aria-current="page"'}><i class="grid-icon" aria-hidden="true"></i>All entries</a>
    <a class="nav-home" href="/entries/home" ${active === 'home' ? 'aria-current="page"' : ''}>My work</a>
    ${active==='E1'?'':`<a class="nav-home" href="/entries/approvals" ${active === 'approvals' ? 'aria-current="page"' : ''}>My approvals</a>`}
    <a class="nav-home" href="/entries/alerts" ${active === 'alerts' ? 'aria-current="page"' : ''}>My alerts</a>
    <a class="nav-home" href="/entries/inventory-opening" ${active==='inventory-opening'?'aria-current="page"':''}>Inventory opening</a>
    ${types || hosted ? `<a class="nav-home" href="/entries/opening-stock" ${active==='opening-stock'?'aria-current="page"':''}>Opening stock</a>` : ''}
    ${groups.filter(group => visible.some(entry => entry.group === group)).map(group => `<details ${(!active && group === 'Buy') || byId[active]?.group === group ? 'open' : ''}>
      <summary><span>${group}</span><small>${visible.filter(e => e.group === group).length}</small></summary>
      ${visible.filter(e => e.group === group).map(e => `<a href="/entries/type/${e.id}" ${active === e.id ? 'aria-current="page"' : ''}><small>${e.code}</small><span>${esc(e.name)}</span></a>`).join('')}
      </details>`).join('')}`;
  return `<aside class="rail"><div class="rail-title"><span>${simple ? 'Diesel' : 'Entry'}</span>
    <button type="button" id="rail-toggle" title="Hide the menu">☰ Hide menu</button>
    <button id="nav-toggle" aria-controls="entry-navigation" aria-expanded="${['dashboard','workspace'].includes(active)}" hidden>Browse entries</button></div>
    <nav id="entry-navigation" aria-label="Diesel entries">
    <button type="button" id="global-search-open" class="rail-search" hidden>${icons.search}<span>Search modules…</span><kbd>Ctrl K</kbd></button>
    <a class="nav-main" href="/entries/dashboard" ${active === 'dashboard' ? 'aria-current="page"' : ''}>${icons.dashboard}Dashboard</a>
    <a class="nav-main" href="/entries/workspace" ${active === 'workspace' ? 'aria-current="page"' : ''}>${icons.workspace}Workspace</a>
    ${simple ? shortMenu : fullMenu}
    ${canOpenMasters === false || simple ? '' : '<a class="masters-link" href="/">← Masters</a>'}</nav></aside>`;
}

// The search box, its menu button, the clock, the bell and Help, for pages outside the entry shell (the master pages)
// to add to themselves, so every Diesel page has the same top bar tools.
export const shellParts = actor => `<template id="shell-parts"><button type="button" id="global-search-open" class="rail-search">${icons.search}<span>Search modules…</span><kbd>Ctrl K</kbd></button>
  <span class="today-clock" id="today-clock">${icons.calendar}<time id="today-date"></time>${icons.clock}<time id="today-time"></time></span>
  <a class="pending-bell" id="pending-bell" href="${treasuryOnly(actor)?waitingPath:'/entries/approvals'}" title="Waiting for you" hidden>${icons.bell}<b id="pending-count"></b><span class="sr-only">items waiting for you</span></a>
  <button type="button" id="help-open" class="page-tool" title="How to use this page">? Help</button>${searchDialog(actor, '')}${helpDialog('masters')}</template>`;

// "How to use this page": what the page is for and the steps on it, plus the shortcuts that work everywhere.
const pageHelp = {
  dashboard: ['Figures and charts for the period and site you choose, worked out from saved entries.',
    ['Pick a period (Today, 7 Days … or your own From and To dates) and a site, then press Show.', 'Use the tabs to look at Overview, Buy, Receive, Stock Storage, Fuel Issued or Accounts & Billing.',
      'Click any card to open the records behind it.', 'Double-click a document number to open it.', 'Closing stock of a site is the total of all its storage locations, as on the To date.']],
  workspace: ['Every entry as a card, grouped the way the department works.', ['Click a card to open that entry’s register.', 'Press + New on a card to start an entry your role makes.', 'Use the filter box to find an entry by name.']],
  approvals: ['Entries waiting for your approval in the role you are signed in as.', ['Open an entry to read it in full.', 'Approve it, or return it to its maker with a reason.']],
  alerts: ['Things at your site that need attention, such as late approvals or low stock.', ['Open the entry named in the alert and act on it.']],
  masters: ['Reference data used by every entry: suppliers, rates, items, storage and the rest.',
    ['On Master Data, click a master’s card to open its records; the filter box also finds a master by a field name.', 'Press + Add new on a master to enter a record, or Import to bring in an Excel or CSV file.',
      'Masters marked Pulse come from Pulse and are kept up to date from there.', 'Data overview lists records that need correcting, with a link to each one.']],
  home: ['The entries your role makes, and what is waiting for you today.', ['Pick an entry to start it.', 'Open My approvals or My alerts to clear what is waiting.']],
};
const everywhere = ['Ctrl + K searches every page, master and saved entry.', 'Alt + A on a saved entry or a list opens a new blank form of the same kind.', 'Enter moves to the next field; a new entry keeps what you type until you save it.',
  'A saved record has a Print button that prints it without the menus.'];
function helpDialog(active) {
  const entry = byId[active];
  const [about, steps] = entry ? [entry.name + (entry.maker ? ' — made by the ' + entry.maker + '.' : '.'),
    ['The register lists every saved ' + entry.name.toLowerCase() + ' of this site; use Search, Status and the dates to narrow it.', 'Press New entry, fill the fields marked * and save. A red “Not saved” message tells you what to correct.',
      'Tick records to export only those, and use Columns to hide what you do not need.', 'Open a saved record to read, print or download it.']]
    : pageHelp[active] ?? ['The register of every entry saved at this site.', ['Use Search, Status and the dates to find an entry.', 'Click an entry to open it.', 'Use the menu on the left or Ctrl + K to go anywhere else.']];
  return `<dialog id="page-help" aria-label="How to use this page"><form method="dialog"><h2>How to use this page</h2><p>${esc(about)}</p>
    <ol>${steps.map(step => `<li>${esc(step)}</li>`).join('')}</ol><h3>Works on every page</h3><ul>${everywhere.map(tip => `<li>${esc(tip)}</li>`).join('')}</ul>
    <button class="primary">Close</button></form></dialog>`;
}

// Where a person is posted and which sites they may work on, both from Pulse. The site and role Diesel happens to be
// working in are never shown as theirs: those change with the entry last opened.
const officeNames = [[/\boffice\b.*chandrapur/i, 'CMPL Chandrapur'], [/\boffice\b.*nagpur/i, 'CMPL Nagpur'], [/^chandrapur$/i, 'CMPL Chandrapur'], [/^nagpur$/i, 'CMPL Nagpur']];
const postedSite = name => officeNames.find(([pattern]) => pattern.test(name))?.[1] ?? name;
export function profileSites(person) {
  const sites = [...new Set((person?.sites ?? []).map(postedSite))];
  const site = postedSite(person?.site || '') || (sites.length === 1 ? sites[0] : '');
  const all = entrySites.every(row => sites.includes(row.name));
  return { site, access: all ? 'All sites' : sites.length && !(sites.length === 1 && sites[0] === site) ? sites.join(', ') : '' };
}

// The person signed in, at the top right of every page: name, employee code, site and access, and Log out.
export function profileMenu(actor) {
  const person = actor.person ?? (actor.assignments ? { name: actor.requestedBy ?? actor.name ?? actor.id } : null);
  if (!person?.name && !actor.assignments && !actor.hosted) return '';
  // The Employee Master's name where Pulse gives it; otherwise the account's name.
  const name = actor.employee?.name || person?.name || actor.requestedBy || 'Signed in';
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toUpperCase() || '?';
  const { site, access } = profileSites(person);
  const code = actor.employee?.empId || person?.empId || '';
  const line = (label, value) => value ? `<div><span>${esc(label)}</span><b>${esc(value)}</b></div>` : '';
  return `<details class="profile-menu"><summary title="Your profile"><span class="profile-avatar" aria-hidden="true">${esc(initials)}</span><span class="profile-name">${esc(name)}</span></summary>
    <div class="profile-pop" role="dialog" aria-label="Your profile"><div class="profile-head"><span class="profile-avatar big" aria-hidden="true">${esc(initials)}</span><div><b>${esc(name)}</b><small>${esc(person?.email || person?.login || '')}</small></div></div>
      <div class="profile-lines">${line('Employee code', code)}${line('Site', site)}${line('Access', access)}</div>
      <form method="post" action="/api/sign-out"><button type="submit" class="profile-logout">Log out</button></form></div></details>`;
}

// Each deploy's styles and scripts load under the release's own address, so a browser never keeps last release's copy.
const releaseTag = release.releaseCommit ? String(release.releaseCommit).slice(0, 12) : '';
const versioned = html => releaseTag ? html.replace(/((?:href|src)="\/(?:entries|theme|masters|app-install)\/assets\/[\w./-]+\.(?:css|js))"/g, '$1?v=' + releaseTag + '"') : html;
export function page(...args) { return versioned(pageHtml(...args)); }
function pageHtml(title, actor, active, back, body, heading, remoteApproval = false,indentSiteInForm=false) {
  // Print is offered on a saved record, the one page people print.
  const printable = String(back).startsWith('/entries/record/');
  const menuDefault=['dashboard','workspace'].includes(active)?'shown':'hidden';
  return `<!doctype html><html lang="en" data-menu-default="${menuDefault}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · Diesel entries</title>${themeHead}
    <link rel="stylesheet" href="/entries/assets/entries.css"><link rel="stylesheet" href="/entries/assets/workspace.css"><script type="module" src="/entries/assets/smart-pick.js"></script><script type="module" src="/entries/assets/amount-commas.js"></script><script defer src="/entries/assets/workspace-shell.js"></script>${active==='E1'?'<link rel="stylesheet" href="/entries/assets/indent.css">':''}${active==='E2'?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><script type="module" src="/entries/assets/purchase-order-form.js"></script>':''}${active==='E4'?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><link rel="stylesheet" href="/entries/assets/delivery-schedule.css"><script type="module" src="/entries/assets/delivery-schedule-form.js"></script><script type="module" src="/entries/assets/delivery-schedule-actions.js"></script>':''}${active==='E7'?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><link rel="stylesheet" href="/entries/assets/grn.css"><script type="module" src="/entries/assets/grn-form.js"></script>':''}${active==='E18'?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><link rel="stylesheet" href="/entries/assets/delivery-schedule.css"><link rel="stylesheet" href="/entries/assets/material-in.css"><script type="module" src="/entries/assets/material-in-form.js"></script>':''}${active==='E8'?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><link rel="stylesheet" href="/entries/assets/supplier-bill.css"><script type="module" src="/entries/assets/supplier-bill-form.js"></script>':''}${active==='E9'?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><link rel="stylesheet" href="/entries/assets/supplier-bill.css"><link rel="stylesheet" href="/entries/assets/freight-advice.css"><script type="module" src="/entries/assets/freight-advice-form.js"></script>':''}${active==='E23'?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><link rel="stylesheet" href="/entries/assets/debit-note.css"><script type="module" src="/entries/assets/debit-note-form.js"></script>':''}${active==='E21'?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><link rel="stylesheet" href="/entries/assets/voucher.css"><script type="module" src="/entries/assets/voucher-form.js"></script>':''}${active==='E24'?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><link rel="stylesheet" href="/entries/assets/voucher.css"><link rel="stylesheet" href="/entries/assets/manual-voucher.css"><script type="module" src="/entries/assets/manual-voucher-form.js"></script>':''}${active==='E3'?'<link rel="stylesheet" href="/entries/assets/payment-advice.css"><script type="module" src="/entries/assets/payment-advice.js"></script><script type="module" src="/entries/assets/party-ledger.js"></script><script defer src="/entries/assets/payment-to-pay.js"></script>':''}<script defer src="/entries/assets/entry-form.js"></script>
    <script defer src="/entries/assets/field-navigation.js"></script><script defer src="/entries/assets/document-links.js"></script>${active==='dashboard'?'<script defer src="/entries/assets/dashboard.js"></script>':''}${active === 'E2' ? '<script type="module" src="/entries/assets/purchase-order-indents.js"></script>' : ''}${remoteApproval ? '<script defer src="/entries/assets/remote-approval.js"></script>' : ''}
    ${active==='approvals' ? '<script defer src="/entries/assets/approval-inbox.js"></script>' : ''}<script defer src="/entries/assets/field-states.js"></script>
    ${active==='E11' && actor.siteEntryTypes ? '<script type="module" src="/entries/assets/fuel-issue-form.js"></script>' : ''}
    ${active==='E10A' && actor.siteEntryTypes ? '<script type="module" src="/entries/assets/home-tank.js"></script>' : ''}
    ${(['E5','E6','E10A','E10B','E12','E14'].includes(active) || (active==='E11' && actor.siteEntryTypes)) ? '<script defer src="/entries/assets/qr-decoder.js"></script><script defer src="/entries/assets/phone-capture.js"></script>' : ''}
    ${active==='E22'?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><link rel="stylesheet" href="/entries/assets/transfer.css"><link rel="stylesheet" href="/entries/assets/stock-journal.css"><script type="module" src="/entries/assets/stock-journal.js"></script>':''}
    ${active==='E25'?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><link rel="stylesheet" href="/entries/assets/transfer.css"><link rel="stylesheet" href="/entries/assets/stock-journal.css"><link rel="stylesheet" href="/entries/assets/chargeable-issue.css"><script type="module" src="/entries/assets/chargeable-issue.js"></script>':''}
    ${['E19','E20'].includes(active)?'<link rel="stylesheet" href="/entries/assets/purchase-order.css"><link rel="stylesheet" href="/entries/assets/transfer.css"><script type="module" src="/entries/assets/transfer-form.js"></script>':''}
    <link rel="stylesheet" href="/entries/assets/standard.css">
    ${active==='stock-statement' ? '<link rel="stylesheet" href="/entries/assets/stock-statement.css"><script type="module" src="/entries/assets/stock-statement.js"></script>' : ''}
    ${active==='inventory-opening' ? '<link rel="stylesheet" href="/entries/assets/inventory-opening.css"><script type="module" src="/entries/assets/inventory-opening.js"></script>' : ''}
    ${active==='account-ledger' ? '<link rel="stylesheet" href="/entries/assets/stock-movement-dump.css"><link rel="stylesheet" href="/entries/assets/account-ledger.css"><script type="module" src="/entries/assets/account-ledger.js"></script>' : ''}
    ${active==='deleted-entries' ? '<link rel="stylesheet" href="/entries/assets/stock-movement-dump.css"><link rel="stylesheet" href="/entries/assets/diesel-report.css">' : ''}
    ${active==='diesel-report' ? '<link rel="stylesheet" href="/entries/assets/stock-movement-dump.css"><link rel="stylesheet" href="/entries/assets/diesel-report.css"><script type="module" src="/entries/assets/diesel-report.js"></script>' : ''}
    ${active==='reports' ? '<script type="module" src="/entries/assets/reports-search.js"></script><link rel="stylesheet" href="/entries/assets/stock-movement-dump.css"><link rel="stylesheet" href="/entries/assets/reports.css">' : ''}
    ${active==='payment-advice-report' ? '<link rel="stylesheet" href="/entries/assets/stock-movement-dump.css"><link rel="stylesheet" href="/entries/assets/payment-advice-report.css"><script type="module" src="/entries/assets/payment-advice-report.js"></script>' : ''}
    ${active==='stock-movement-dump' ? '<link rel="stylesheet" href="/entries/assets/stock-movement-dump.css"><script type="module" src="/entries/assets/stock-movement-dump.js"></script>' : ''}
    ${active==='E11' && !actor.siteEntryTypes ? '<link rel="stylesheet" href="/entries/assets/fuel-issue.css"><script type="module" src="/entries/assets/fuel-issue-register.js"></script>' : ''}
    <link rel="stylesheet" href="/entries/assets/compact.css"><script defer src="/entries/assets/page-layout.js"></script><link rel="stylesheet" href="/entries/assets/mobile.css"><script defer src="/entries/assets/mobile-cards.js"></script>
    </head><body${byId[active]?` data-dept="${esc(categoryOf(active)?.id??'')}"`:['stock-statement','inventory-opening','stock-movement-dump'].includes(active)?' data-dept="stock"':['ledger','payment-advice-report','account-ledger'].includes(active)?' data-dept="accounts"':''} class="${active==='E1'?'indent-workspace':['E2','E4','E7','E8','E9','E18','E19','E20','E21','E22','E25'].includes(active)?'order-workspace':''}${active === 'E21' ? ' voucher-workspace' : ''}${active === 'E8' ? ' supplier-bill-workspace' : ''}${active === 'E9' ? ' supplier-bill-workspace freight-advice-workspace' : ''}${active === 'E2' ? ' purchase-order-workspace' : ''}${active === 'E3' ? ' payment-workspace' : ''}${active === 'E18' ? ' material-in-workspace' : ''}" data-actor="${esc(actor.actionContext ?? actor.id)}" data-hosted="${Boolean(actor.hosted)}" data-offline-scope="${esc(actor.offlineScope)}">
    <a href="#workspace" class="skip-link">Skip to workspace</a>
    <header class="masthead"><a class="brand" href="/"><img src="/masters/assets/pulse.png" alt="" width="34" height="34"><span>Caliber <b>Pulse</b></span><em>Diesel</em></a>
    <div class="tools"><button type="button" class="top-search" data-open-search title="Search documents, vehicles, suppliers and pages (Ctrl + K)">${icons.search}<span>Search number, vehicle, supplier…</span><kbd>Ctrl K</kbd></button><a class="pending-bell" id="pending-bell" href="${treasuryOnly(actor)?waitingPath:'/entries/approvals'}" title="Waiting for you" hidden>${icons.bell}<b id="pending-count"></b><span class="sr-only">items waiting for you</span></a><span class="today-clock" id="today-clock" hidden>${icons.calendar}<time id="today-date"></time>${icons.clock}<time id="today-time"></time></span><span class="environment" hidden>${actor.siteEntryTypes ? (actor.hosted?'Site stock workspace':'Local site stock workspace') : actor.assignments ? 'Role-based pilot · sample data' : actor.trial ? 'Trial workspace · sample data · not live records' : actor.hosted?'Personal review · sample data':'Local review · sample data'}</span>${themeToggle}${profileMenu(actor)}</div></header>
    <div class="shell">${navigation(active,actor)}<main id="workspace" tabindex="-1">
    <div class="context-bar"><div class="crumb"><button type="button" id="rail-show" title="Show the menu" hidden>☰ Show menu</button><button type="button" id="go-back" title="Back to the screen you came from" data-fallback="${esc(crumbs(active, back, title).filter(([, href]) => href).at(-1)?.[1] ?? '/entries/dashboard')}">← Back</button><nav class="crumb-path" aria-label="You are here">${crumbs(active, back, title).map(([name, href], index, all) => (index ? '<i aria-hidden="true">›</i>' : '') + (href && index < all.length - 1 ? `<a href="${esc(href)}">${esc(name)}</a>` : `<span aria-current="page">${esc(name)}</span>`)).join('')}</nav></div><div class="page-tools">${printable ? '<button type="button" id="print-page" class="page-tool" title="Print this record" hidden>Print</button>' : ''}<button type="button" id="help-open" class="page-tool" title="How to use this page" hidden>? Help</button></div></div>${active==='E1'&&indentSiteInForm?indentSiteForm(actor,true):''}
    ${heading ?? `<h1>${esc(title)}</h1>`}${body}<output id="sync-status" aria-live="polite"></output>
    <section id="offline-entries" hidden><h2>Entries waiting to sync</h2><ul></ul></section></main></div>${searchDialog(actor, active)}${helpDialog(active)}</body></html>`;
}
