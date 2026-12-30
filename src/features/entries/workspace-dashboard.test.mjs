import assert from 'node:assert/strict';
import test from 'node:test';
import { dashboardFigures, period, presets } from './dashboard-figures.mjs';
import { dashboardPage } from './dashboard-page.mjs';
import { workspaceFor } from './workspace-map.mjs';
import { workspacePage } from './workspace-page.mjs';
import { roleKey } from './review-masters.mjs';
import { masterSidebar } from '../masters/master-sidebar.mjs';

const actor = { id: 'Jayant-buyer', site: 'Jayant', profile: 'procurement-executive' };
const row = (type, day, status, result = {}, data = {}) => ({ id: type + day + status, type, day, status, rev: 1, site: 'Jayant', number: type + '-1', result, data });

test('the workspace groups every menu entry under the department headings and keeps gate entry off it', () => {
  const list = workspaceFor(actor);
  assert.deepEqual(list.map(category => category.name), ['BUY', 'RECEIVE', 'STOCK STORAGE MANAGEMENT', 'VEHICLE FUEL ENTRY', 'ACCOUNTS & BILLING']);
  assert.deepEqual(list[0].modules.map(module => module.id), ['E1', 'E2', 'E3', 'E4']);
  assert.deepEqual(list[1].modules.map(module => module.id), ['E18', 'E7']);
  const placed = list.flatMap(category => category.modules.filter(module => !module.report).map(module => module.id));
  assert.equal(new Set(placed).size, placed.length);
  assert.deepEqual(list[2].modules.map(module => module.id), ['E19', 'E20', 'E22', 'stock-statement'], 'Stock Storage Management offers the two transfers, the Stock Journal and the Stock Statement');
  assert.equal(list[2].modules[3].href, '/entries/stock-statement');
  assert.ok(!placed.includes('E5') && !placed.includes('E6') && placed.length === 15, 'the gate entry, the separate inspection, the five older stock entries, Contractor recovery and the Control entries have no card');
  for (const older of ['E12', 'E10A', 'E10B', 'E10C', 'E14', 'E13', 'E15', 'E16', 'E17']) assert.ok(!placed.includes(older), older + ' has no card');
  // The workspace keeps names and actions without small explanatory lines.
  const buyer = { ...actor, profile: roleKey('Procurement Executive') };
  const html = workspacePage(buyer, [row('E2', '2026-11-27', 'Posted'), { ...row('E2', '2026-11-26', 'Awaiting approval'), id: 'w' }, { ...row('E2', '2026-11-25', 'Returned'), id: 'r' }, { ...row('E2', '2026-11-24', 'Draft'), id: 'd', rev: 0 }]);
  assert.match(html, /<h1>Workspace<\/h1>/);
  assert.doesNotMatch(html, /everything the department records|Requirement, ordering, payment and tanker allocation|ws-badge|<small>3 records/);
  assert.match(html, /<section class="ws-group cat-buy ws-span-4" id="cat-buy"><h2><span class="ws-icon small">.*?<\/span>BUY<\/h2>/s);
  assert.match(html, /<div class="ws-heading ws-heading-bar">[\s\S]*?<h1>Workspace<\/h1>[\s\S]*?id="workspace-filter"/, 'the filter sits beside the Workspace heading');
  assert.doesNotMatch(html, /\d+ modules? in \d+ areas?/, 'the heading carries no module count');
  assert.match(html, /<a class="ws-card-open" href="\/entries\/type\/E2" title="[^"]+">[\s\S]*?<b>Purchase order<\/b><small>[^<]+<\/small><\/span>/);
  assert.match(html, /<a class="ws-new" href="\/entries\/new\/E2" title="Start a new Purchase order">New entry<\/a>/);
  assert.match(html, /method="post" action="\/entries\/start\/E7"><button class="ws-new"/, 'another module opens its form through a verified assignment');
  assert.doesNotMatch(html,/entry-action-menu/,'Workspace has no Options button');
  assert.doesNotMatch(html,/ws-module-menu|<summary[^>]*>Options|>Approval<\/a>/,'modules only offer New entry without a dropdown');
  // Every module has New entry except Delivery \/ Diversion Schedule, which Pulse makes when a PO is approved.
  assert.equal((html.match(/class="ws-new"/g)??[]).length, placed.filter(id => id !== 'E4').length, 'every workspace module but Delivery \/ Diversion Schedule has New entry');
  assert.doesNotMatch(html, /href="\/entries\/new\/E4"/);
  assert.ok(html.includes('id="workspace-filter"') && html.indexOf('>BUY<') < html.indexOf('>RECEIVE<') && html.indexOf('>RECEIVE<') < html.indexOf('>ACCOUNTS &amp; BILLING<') && !html.includes('>CONTROL<'), 'categories stay in work order');
  // The menu and the search box reach the new pages from any entry page.
  for (const part of ['href="/entries/dashboard"', 'href="/entries/workspace" aria-current="page"', 'href="/master-data"', 'id="global-search"', 'All entries'])
    assert.ok(html.includes(part), part);
});

test('dashboard periods follow the presets, a custom range and the April financial year', () => {
  assert.deepEqual(presets('2026-11-27').map(preset => [preset.label, preset.from]), [['Today', '2026-11-27'], ['7 Days', '2026-11-21'], ['30 Days', '2026-10-29'],
    ['This Month', '2026-11-01'], ['This Quarter', '2026-10-01'], ['FY 2026-27', '2026-04-01']]);
  assert.equal(presets('2026-02-10')[5].from, '2025-04-01');
  assert.deepEqual(period({}, '2026-11-27'), { preset: '30d', from: '2026-10-29', to: '2026-11-27', group: '' });
  assert.deepEqual(period({ from: '2026-11-01', to: '2026-11-05' }, '2026-11-27'), { preset: '', from: '2026-11-01', to: '2026-11-05', group: '' });
  assert.equal(period({ group: 'week' }, '2026-11-27').group, 'week', 'the charts can be grouped by week');
  assert.equal(period({ from: '2026-11-09', to: '2026-11-05' }, '2026-11-27').preset, '30d');
});

test('dashboard figures come only from saved entries in the period, and closing stock is the total of every storage location', () => {
  const rows = [
    row('E2', '2026-11-20', 'Posted', { litres: 20000, value: 1800000 }, { supplier: 'NAYARA' }), row('E2', '2026-11-21', 'Awaiting approval', { litres: 10000, value: 920000 }, { supplier: 'BPCL' }),
    row('E2', '2026-10-01', 'Posted', { litres: 5000, value: 450000 }), row('E2', '2026-11-22', 'Draft', { litres: 1, value: 1 }),
    { ...row('E7', '2026-11-22', 'Posted', { accepted: 19900, invoiceLitres: 20000, shortage: 100, value: 1791000, supplier: 'NAYARA' }), id: 'grn-1' },
    { ...row('E7', '2026-11-23', 'Posted', { accepted: 9950, invoiceLitres: 10000, shortage: 50, value: 915400, supplier: 'BPCL' }), id: 'grn-2', site: 'Sasti' },
    { ...row('E8', '2026-11-24', 'Posted', { pbAmount: 1791000, supplier: 'NAYARA' }, { grn: 'grn-1', bill: 'B-1' }), id: 'bill-1' },
    { ...row('E11', '2026-11-23', 'Posted', { litres: 300 }, { shift: 'Morning', vehicle: 'V-335' }), id: 'i1' }, { ...row('E11', '2026-11-24', 'Posted', { litres: 500 }, { shift: 'Evening', vehicle: 'T-10' }), id: 'i2' },
    row('E1', '2026-11-19', 'Posted', { requested: 20000 }), row('E3', '2026-11-21', 'Posted', { amount: 1000000 }), row('E19', '2026-11-25', 'Posted'), row('E20', '2026-11-25', 'Posted'),
  ];
  // Sasti has three storage locations: its closing stock is their total.
  const movements = [{ site: 'Jayant', storage: 'JCS 1', qty: 19900, date: '2026-11-22' }, { site: 'Jayant', storage: 'JCS 1', qty: -800, date: '2026-11-24' },
    { site: 'Sasti', storage: 'SCS', qty: 18000, date: '2026-11-23' }, { site: 'Sasti', storage: 'T7', qty: 2500, date: '2026-11-23' }, { site: 'Sasti', storage: 'T9', qty: 1200, date: '2026-11-24' },
    { site: 'Sasti', storage: 'T9', qty: 999, date: '2026-11-30' }];
  const names = { Jayant: 'Jayant OC', Sasti: 'Sasti OC' }, type = { 'V-335': 'Dumper', 'T-10': 'Excavator' };
  const figures = dashboardFigures(rows, { from: '2026-11-18', to: '2026-11-27' }, { movements, siteName: site => names[site], vehicleType: vehicle => type[vehicle] });
  assert.deepEqual(figures.stockBySite, [{ name: 'Sasti OC', litres: 21700 }, { name: 'Jayant OC', litres: 19100 }], 'a site is the total of its storage locations, as on the To date');
  // Opening stock is what every storage held the day before the period: nothing had moved before 18 Nov.
  assert.deepEqual(figures.overview, { opening: 0, openingValue: 0, openingBroughtIn: false, received: 29850, receivedValue: 2706400, grns: 2, issued: 800, issuedValue: 0, fuelEntries: 2, closing: 40800, closingValue: 0, shortage: 150, shortagePercent: 0.5, daysOfCover: 255 });
  assert.deepEqual(figures.buy, { indents: 1, orders: 2, ordered: 30000, orderValue: 2720000, averageRate: 90.67, payments: 1, paid: 1000000 });
  assert.deepEqual(figures.accounts, { bills: 1, billValue: 1791000, pending: 1, pendingValue: 915400, payments: 1 });
  assert.deepEqual(figures.pendingBySite, [{ name: 'Sasti OC', count: 1, value: 915400 }]);
  assert.deepEqual([figures.stock.siteTransfers, figures.stock.internalTransfers, figures.issue.perDay, figures.issue.issueDays, figures.per, figures.trend.length], [1, 1, 160, 5, 'daily', 10]);
  assert.deepEqual(figures.issueByType.map(row => [row.name, row.litres]), [['Excavator', 500], ['Dumper', 300]]);
  assert.deepEqual(figures.issueByShift.map(row => row.name), ['Morning', 'Evening']);
  assert.deepEqual(figures.poBySupplier.map(row => [row.name, row.litres, row.rate]), [['NAYARA', 20000, 90], ['BPCL', 10000, 92]]);
  assert.deepEqual(figures.shortageBySupplier.map(row => [row.name, row.percent]), [['NAYARA', 0.5], ['BPCL', 0.5]]);
  assert.equal(figures.trend.find(point => point.label === '24-11-2026').closing, 40800);
  assert.equal(dashboardFigures(rows, { from: '2026-04-01', to: '2026-11-27' }).per, 'monthly');

  const sites = [['Jayant', 'Jayant OC'], ['Sasti', 'Sasti OC']], base = { sites, site: 'all', today: '2026-11-27', movements, vehicleType: vehicle => type[vehicle] };
  const page = tab => dashboardPage(actor, rows, { tab, from: '2026-11-18', to: '2026-11-27' }, base);
  const expect = {
    overview: ['Diesel Opening', 'Diesel Received', 'Diesel Issued', 'Closing Stock', 'Shortage', 'Days of Cover', 'Diesel Received vs Issued', 'Average Purchase Rate', '40.8<small>KL</small>', '<strong>21.7</strong> KL · all storage locations', '<em>53%</em>', 'class="chart-line accent"', '<b class="kpi-worth">₹ 27.06 lakh</b>', 'class="chart-cursor"', '&quot;l&quot;:&quot;22-11-2026&quot;,&quot;v&quot;:[[&quot;Received&quot;,&quot;19.9 KL&quot;,&quot;series-0&quot;]', '[&quot;Issued&quot;,&quot;0 KL&quot;,&quot;accent&quot;]]', 'class="chart-value"', 'class="chart-axis chart-date"', '>22-11</text>', 'Nov 2026'],
    buy: ['Indents Raised', 'Purchase Orders', 'Ordered Qty', 'PO Value', 'Average Rate', 'Payment Advices', 'PO Qty and Value by Supplier', 'Average Rate by Supplier', 'Average Purchase Rate Trend', 'Recent PO Records'],
    receive: ['GRNs Made', 'Qty Received', 'Invoice Qty', 'Received Value', 'Diesel Received', 'Shortage % by Supplier', 'GRNs Made by Site', 'Recent GRNs'],
    stock: ['Closing Stock', 'Days of Cover', 'Site to Site Transfers', 'Internal Transfers', 'Closing Stock by Site', 'Closing Stock Trend', 'Recent Transfers'],
    issue: ['Diesel Issued', 'Fuel Entries', 'Average Daily Issue', 'Issue by Equipment Type', 'Issue by Shift', 'Diesel Issue Trend', 'Recent Fuel Issue Records', 'Excavator'],
    accounts: ['Purchase Bills Booked', 'Bills Value', 'Pending Bills', 'Pending Value', 'Payment Advices', 'Pending Bills by Site', 'Bill Value by Supplier', 'Recent Purchase Bills'],
  };
  for (const [tab, parts] of Object.entries(expect)) {
    const html = page(tab);
    for (const part of parts) assert.ok(html.includes(part), tab + ': ' + part);
    assert.ok(!html.includes(' style='), 'the page keeps to the no-inline-style rule');
  }
  const removed = { overview: ['data-dash-item="Purchase Value" href', 'Issue by Equipment Type', 'Recently opened', 'Recent GRNs', 'Recent Goods Receipts', '<h2>Waiting for you'], buy: ['Purchase Value', 'Delivery \/ Diversion Schedules'],
    stock: ['Storage Capacity', 'Utilisation', 'Retail Pump'], issue: ['Avg per Entry'], accounts: ['Debit Notes', 'Contractor Recoveries', 'Receipt → Bill'] };
  for (const [tab, parts] of Object.entries(removed)) for (const part of parts) assert.ok(!page(tab).includes(part), tab + ' no longer shows ' + part);
  assert.match(page('overview'), /<div class="kpi-grid n6">/);
  // Needs attention comes first on the Overview: shortage above 0.30% and the GRN not yet billed, each opening what is behind it.
  const overview = page('overview');
  assert.ok(overview.indexOf('<section class="attention"') < overview.indexOf('<div class="kpi-grid'), 'Needs attention sits above the cards');
  assert.match(overview, /<h2>Needs attention <small>2<\/small><\/h2>/);
  assert.match(overview, /<b>Shortage 150 L<\/b><small>0\.50% of invoice quantity, above 0\.30%<\/small>/);
  assert.match(overview, /<b>1 GRN not billed<\/b><small>₹ 9\.15 lakh waiting for a purchase bill<\/small>/);
  assert.match(overview, /href="\/entries\/dashboard\?tab=accounts&amp;/);
  assert.ok(!page('buy').includes('class="attention'), 'only the Overview carries it');
  assert.match(dashboardPage(actor, [], {}, { sites, site: 'all', today: '2026-11-27' }), /class="attention calm"[^]*Nothing needs attention for this period and site\./);
  assert.match(dashboardPage(actor, rows, { tab: 'vehicle' }, base), /aria-current="page"><svg[^]*?<span>Fuel Issued<\/span>/, 'an old Vehicle Fuel link opens Fuel Issued');
});

test('dashboard cards open their records and show the change from the period before', () => {
  const rows = [row('E7', '2026-11-20', 'Posted', { accepted: 20000, value: 1800000 }), row('E7', '2026-11-10', 'Posted', { accepted: 10000, value: 900000 })];
  const html = dashboardPage(actor, rows, { from: '2026-11-18', to: '2026-11-27' }, { sites: [['Jayant', 'Jayant OC']], site: 'all', today: '2026-11-27' });
  assert.match(html, /<a class="kpi" data-dash-item="Diesel Received" href="\/entries\/type\/E7\?from=2026-11-18&amp;to=2026-11-27&amp;sites=all" title="Open these records"><span class="kpi-top"><span class="kpi-label">Diesel Received<\/span>/);
  assert.match(html, /class="kpi-change up" title="Against the period just before">▲ 100% vs last period<\/span>/);
  assert.ok(html.includes('id="pending-bell"') && !html.includes('favourite') && !html.includes('id="print-page"'), 'no favourites, and Print only on a saved record');
});

test('the masters menu opens the Dashboard, the Workspace and Master Data from its top links', () => {
  const html = masterSidebar({ masterData: true, masterDataCurrent: true, pulseMasters: true });
  assert.match(html, /<div class="main-links"><a href="\/entries\/dashboard">.*Dashboard<\/a>\s*<a href="\/entries\/workspace">.*Workspace<\/a>\s*<a href="\/entries">.*All entries<\/a>\s*<a href="\/master-data" aria-current="page">.*Master Data<\/a>\s*<a href="\/master-insights\?view=checks">.*Data overview<\/a><\/div>/s);
  // The short menu: no list of masters and no separate Master list, only the approver lists below the main links.
  assert.ok(!html.includes('master-data-list') && !html.includes('master-list') && !html.includes('master-search'));
  assert.match(html, /<summary>.*Approvers<\/summary><ul aria-label="Approver lists"><li><a href="\/indent-approvers">Indent approvers<\/a><\/li><li><a href="\/po-approvers">PO approvers<\/a><\/li><li><a href="\/payment-approvers">Payment approvers<\/a><\/li><li><a href="\/iut-approvers">IUT approvers<\/a><\/li><li><a href="\/summary-recipients">Summary recipients<\/a><\/li><li><a href="\/payment-groups">Payment groups<\/a><\/li><\/ul>/);
  // The local workspace has no cards page, so its menu still lists every master.
  assert.ok(masterSidebar({ masterData: true }).includes('id="master-data-list"') && masterSidebar({}).includes('id="master-list"'));
  assert.ok(!masterSidebar({}).includes('main-links'));
});

test('the search box finds saved entries by number, supplier or vehicle', async () => {
  const { searchRecords, pendingWork } = await import('./record-search.mjs');
  const rows = [
    { ...row('E2', '2026-11-20', 'Posted', { supplier: 'SANDEEP GASOLENES' }), number: 'CMLL/CNG/PO/26-27/002' },
    { ...row('E4', '2026-11-21', 'Posted', { vehicle: 'MH34BZ4330' }, { transporter: 'ASHOK ROADWAYS' }), number: 'E4-LAL-2026-0001' },
    { ...row('E2', '2026-11-22', 'Draft'), number: '', rev: 0 },
  ];
  assert.deepEqual(searchRecords(rows, 'mh34').map(found => found.number), ['E4-LAL-2026-0001']);
  assert.deepEqual(searchRecords(rows, 'sandeep po').map(found => [found.name, found.href]), [['Purchase order', '/entries/record/E22026-11-20Posted']]);
  assert.match(searchRecords(rows, 'ashok')[0].detail, /Jayant · ASHOK ROADWAYS · MH34BZ4330 · Posted/);
  assert.deepEqual([searchRecords(rows, 'x'), searchRecords(rows, ''), searchRecords(rows, 'nothing here')], [[], [], []]);
  const mine = [{ ...row('E2', '2026-11-20', 'Returned'), maker: actor.id }, { ...row('E2', '2026-11-21', 'Draft'), maker: actor.id },
    { ...row('E1', '2026-11-21', 'Saved'), maker: 'someone', decide: { id: 1 } }, { ...row('E2', '2026-11-22', 'Returned'), maker: 'someone' }];
  const { keys, ...counts } = pendingWork(mine, actor);
  assert.deepEqual(counts, { approvals: 1, returned: 1, drafts: 1, total: 2 });
  assert.equal(keys.give.length + keys.back.length, 2, 'each waiting item has its own key, so a seen notification is not shown again');
});

test('a register of one entry type shows quantity and amount with a total', async () => {
  const { registerPage } = await import('./entry-page.mjs');
  const rows = [{ ...row('E2', '2026-11-20', 'Posted', { litres: 20000, value: 1800000 }), maker: 'a' }, { ...row('E2', '2026-11-21', 'Posted', { litres: 5000, value: 450000 }), maker: 'a' },
    { ...row('E2', '2026-11-22', 'Returned', { litres: 999, value: 999 }), maker: 'a' }];
  const html = registerPage(actor, rows, 'E2');
  assert.match(html, /<th class="number">Quantity \(L\)<\/th><th class="number">Amount \(₹\)<\/th>/);
  assert.match(html, /<tfoot><tr><th scope="row" colspan="1">Total · 3 records .*<td class="number">25,000<\/td><td class="number">22,50,000<\/td>/);
  assert.ok(!registerPage(actor, rows, null).includes('<tfoot>'), 'the mixed entry register keeps its columns');
  assert.match(html, /<td class="doc-number"><a class="record-link" href="\/entries\/record\/[^"]+" title="Open Purchase order /, 'a one-type register opens each row from its document number, with no Entry column');
  assert.doesNotMatch(html, /<th>Entry<\/th>|Truck \/ vehicle|Vehicle No\./, 'a purchase order register has no Entry or vehicle column');
  assert.match(html, /href="\/entries\/record\/[^"]+#edit">Edit<\/a><a class="row-action danger" href="\/entries\/record\/[^"]+#delete">Delete<\/a>/, 'each row has Edit and Delete');
  // An empty register says why and what to do next.
  const empty = registerPage(actor, [], 'E2'), filtered = registerPage(actor, rows, 'E2', { q: 'nothing like this' });
  assert.match(empty, /<div class="empty empty-state"><p><strong>No entries match this view\.<\/strong><span>No Purchase order has been saved yet\. Press New entry to make the first one\.<\/span>/);
  assert.match(filtered, /Nothing matches the search, status, location or dates chosen\. Clear the filters to see every record\.<\/span><\/p><div class="empty-actions"><a class="secondary" href="\/entries\/type\/E2\?clear=1" data-clear-filters>Clear filters<\/a>/);
});

test('a long register opens with 100 records, totals all of them, and every page carries help', async () => {
  const { registerPage } = await import('./entry-page.mjs');
  const many = Array.from({ length: 130 }, (_, index) => ({ ...row('E2', '2026-11-20', 'Posted', { litres: 100, value: 1000 }), id: 'po-' + index, maker: 'a' }));
  const html = registerPage(actor, many, 'E2', { status: 'Posted' });
  assert.equal(html.match(/class="record-link"/g).length, 100);
  assert.match(html, /Showing 100 of 130 records · <a href="\/entries\/type\/E2\?status=Posted&amp;rows=200">Show 100 more<\/a> · <a href="\/entries\/type\/E2\?status=Posted&amp;rows=all">Show all<\/a>/);
  assert.match(html, /Total · 130 records .*<td class="number">13,000<\/td><td class="number">1,30,000<\/td>/);
  assert.equal(registerPage(actor, many, 'E2', { rows: 'all' }).match(/class="record-link"/g).length, 130);
  assert.ok(!registerPage(actor, many.slice(0, 5), 'E2').includes('register-more'));
  for (const part of ['id="help-open"', '<dialog id="page-help"', 'Purchase order — made by the Procurement Executive.', 'Ctrl + K searches every page'])
    assert.ok(html.includes(part), part);
  assert.match(dashboardPage(actor, [], {}, { sites: [], site: 'all', stock: [], today: '2026-11-27' }), /Click any card to open the records behind it\./);
});

test('Master Data shows every master as a card with its count, source and missing-field warning', async () => {
  const { masterCards, overview } = await import('../master-insights/insights-page.mjs');
  const data = { masterDataPath: '/master-data', pulse: [{ slug: 'site', name: 'Location Master', count: 3 }],
    masters: [{ slug: 'account-master', name: 'Account Master', count: 1650, incomplete: 165 }, { slug: 'diesel-rate-master', name: 'Rate Master', count: 1 }] };
  const html = masterCards(data);
  assert.match(html, /3 masters · reference data used across the Workspace/);
  assert.match(html, /<a class="master-card" href="\/master-data\?master=account-master" data-fields="[^"]*Parent Group[^"]*">[\s\S]*?<b>Account Master<\/b><small>1,650 records<\/small>\s*<em class="record-incomplete">165 missing required fields<\/em>/);
  assert.match(html, /href="\/pulse-masters\?master=site"[^>]*>[\s\S]*?<b>Location Master<\/b><small>3 records <i class="from-pulse">Pulse<\/i><\/small>/);
  assert.match(html, /<b>Rate Master<\/b><small>1 record<\/small>/);
  assert.ok(html.indexOf('Account Master') < html.indexOf('Location Master') && html.indexOf('Location Master') < html.indexOf('Rate Master'), 'cards are in name order');
  // The Pulse table lives under Data review, not on the cards page.
  const page = overview(data);
  assert.ok(html.includes('id="master-card-filter"') && !html.includes('<h2>From Pulse</h2>'));
  assert.ok(page.includes('<h2>From Pulse</h2>') && page.includes('Pulse data has not been fetched yet.') && !page.includes('master-card'));
});

test('the shared workspace gets the short menu; an assigned role keeps its own list of entries', async () => {
  const { page } = await import('./entry-shell.mjs');
  const short = page('Any', { ...actor, hosted: true, trial: true }, 'E2', '/entries/type/E2', '');
  for (const part of ['href="/entries/dashboard"', 'href="/entries/workspace"', 'All entries</a>', 'href="/master-data"', 'href="/master-insights"', 'Data overview</a>',
    'href="/indent-approvers">Indent approvers</a>', 'href="/po-approvers">PO approvers</a>', 'Trial workspace · sample data · not live records']) assert.ok(short.includes(part), part);
  // My work, My approvals and My alerts stay reachable from the search box and the bell, but are off the menu.
  assert.doesNotMatch(short, /class="nav-home" href="\/entries\/(home|approvals|alerts)"|<summary><span>Buy<\/span>|<small>E2<\/small>|← Masters|id="entry-language"|field-hints|entry-language\.js/);
  assert.ok(!short.includes('id="print-page"') && page('Record', actor, 'E2', '/entries/record/abc', '').includes('id="print-page"'), 'Print is on a saved record only');
  const assigned = page('Any', { ...actor, assignments: [{ key: 'k', site: 'Jayant', role: 'Site Store', profile: 'site-store' }] }, 'E7', '/entries/type/E7', '');
  assert.match(assigned, /My work<\/a>[\s\S]*<summary><span>/);
});

test('a register opened across sites shows the site of each record and carries the choice on its links', async () => {
  const { registerPage } = await import('./entry-page.mjs');
  const { shellParts } = await import('./entry-shell.mjs');
  const rows = [{ ...row('E2', '2026-11-20', 'Posted', { litres: 100, value: 1000 }), maker: 'a' }, { ...row('E2', '2026-11-21', 'Posted', { litres: 200, value: 2000 }), id: 'other', site: 'Sasti', maker: 'a' }];
  const wide = registerPage(actor, rows, 'E2', { sites: 'all', from: '2026-11-18' });
  assert.match(wide, /<th>Document<\/th><th>Site<\/th>/);
  assert.match(wide, /<td>Sasti<\/td>/);
  assert.match(wide, /<input type="hidden" name="sites" value="all"><\/form><p class="register-wide">Showing every site you can open · <a href="\/entries\/type\/E2\?sites=Jayant">Show only Jayant<\/a><\/p>/);
  assert.match(wide, /href="\/entries\/export\.xlsx\?type=E2&amp;[^"]*sites=all"/);
  assert.match(wide, /<th scope="row" colspan="2">Total · 2 records/);
  const own = registerPage(actor, rows.slice(0, 1), 'E2', { sites: 'Jayant' });
  assert.ok(!own.includes('<th>Site</th>') && !own.includes('register-wide'), 'the signed-in site alone is the ordinary register');
  // Master pages borrow the same top bar tools.
  const parts = shellParts(actor);
  for (const id of ['global-search-open', 'today-clock', 'pending-bell', 'help-open', 'global-search', 'page-help']) assert.ok(parts.includes('id="' + id + '"'), id);
  assert.match(parts, /Press \+ Add new on a master to enter a record/);
});

test('All entries has a tab for each kind of entry with records, and the menu carries its own Hide button', async () => {
  const { registerPage } = await import('./entry-page.mjs');
  const rows = [{ ...row('E2', '2026-11-20', 'Posted', { litres: 100, value: 1000 }), maker: 'a' }, { ...row('E2', '2026-11-21', 'Draft'), id: 'd', maker: 'a' }, { ...row('E1', '2026-11-22', 'Posted', { litres: 50 }), maker: 'a' }];
  const all = registerPage(actor, rows, null, { status: 'Posted' });
  assert.match(all, /<h1>All entries<\/h1>/);
  assert.match(all, /<nav class="entry-tabs" aria-label="Kinds of entry"><a href="\/entries\?status=Posted" aria-current="page">All<small>2<\/small><\/a><a href="\/entries\?status=Posted&amp;kind=E1">Diesel indent<small>1<\/small><\/a><a href="\/entries\?status=Posted&amp;kind=E2">Purchase order<small>1<\/small><\/a><\/nav>/);
  const orders = registerPage(actor, rows, null, { kind: 'E2' });
  assert.equal(orders.match(/class="record-link"/g).length, 2);
  assert.match(orders, /kind=E2" aria-current="page">Purchase order<small>2<\/small>/);
  assert.match(orders, /<input type="hidden" name="kind" value="E2"><\/form>/);
  assert.match(orders, /href="\/entries\/export\.xlsx\?type=E2/);
  assert.match(orders, /<th class="number">Quantity \(L\)<\/th>/, 'a tab shows that entry’s quantity and amount');
  assert.ok(!registerPage(actor, rows, 'E2').includes('entry-tabs') && !registerPage(actor, rows.slice(0, 2), null).includes('entry-tabs'), 'no tabs on one entry’s own register, or when there is only one kind');
  // Hide menu sits at the top of the menu; Show menu is on the page for when it is hidden.
  assert.match(all, /<div class="rail-title"><span>Diesel<\/span>\s*<button type="button" id="rail-toggle" title="Hide the menu">☰ Hide menu<\/button>/);
  assert.match(all, /<div class="crumb"><button type="button" id="rail-show" title="Show the menu" hidden>☰ Show menu<\/button>/);
  assert.match(masterSidebar({ masterData: true, pulseMasters: true }), /<button type="button" class="sidebar-hide" data-sidebar-hide hidden>☰ Hide menu<\/button>/);
});

test('the count cards follow the tab and say which kinds of entry the records are', async () => {
  const { registerPage } = await import('./entry-page.mjs');
  const rows = [{ ...row('E2', '2026-11-20', 'Draft'), id: 'a', maker: 'a' }, { ...row('E2', '2026-11-21', 'Awaiting approval'), id: 'b', maker: 'a' }, { ...row('E2', '2026-11-22', 'Posted'), id: 'c', maker: 'a' },
    { ...row('E1', '2026-11-22', 'Saved', { litres: 50 }), id: 'd', maker: 'a' }, { ...row('E1', '2026-11-23', 'Posted', { litres: 50 }), id: 'e', maker: 'a' }];
  const all = registerPage(actor, rows, null, {});
  assert.match(all, /<a class="waiting" href="\/entries\?status=Waiting" ><span class="count-label">Awaiting approval<\/span><strong>2<\/strong>/, 'a saved indent counts as waiting');
  assert.match(all, /<p aria-label="Drafts by entry"><a href="\/entries\?status=Draft&amp;kind=E2">Purchase order <b>1<\/b><\/a><\/p>/);
  assert.match(all, /<p aria-label="Awaiting approval by entry"><a href="\/entries\?status=Waiting&amp;kind=E1">Diesel indent <b>1<\/b><\/a><a href="\/entries\?status=Waiting&amp;kind=E2">Purchase order <b>1<\/b><\/a><\/p>/);
  const orders = registerPage(actor, rows, null, { kind: 'E2' });
  assert.match(orders, /<a class="posted" href="\/entries\?status=Posted&amp;kind=E2" ><span class="count-label">Posted · Purchase order<\/span><strong>1<\/strong>/);
  assert.ok(!orders.includes('by entry"'), 'a single tab needs no breakdown');
  const waitingList = registerPage(actor, rows, null, { status: 'Waiting' });
  assert.equal(waitingList.match(/class="record-link"/g).length, 2, 'the Waiting filter lists every kind of waiting');
});

test('an entry is dated within the last three days, and a quantity is more than zero', async () => {
  const { earliestEntryDay, entryDayMin, entryDateWindow, validateFields } = await import('./entry-rules.mjs');
  assert.equal(earliestEntryDay('2026-11-27'), '2026-11-24');
  assert.equal(earliestEntryDay('2026-03-02'), '2026-02-27');
  assert.equal(entryDayMin('2026-11-27', { rev: 0, day: '2026-11-27' }), '2026-11-24');
  assert.equal(entryDayMin('2026-11-27', { rev: 2, day: '2026-11-10' }), '2026-11-10', 'a saved entry keeps its older date');
  assert.deepEqual([entryDateWindow({}), entryDateWindow({ DIESEL_ENTRY_DATE_WINDOW_DAYS: '7' }), entryDateWindow({ DIESEL_ENTRY_DATE_WINDOW_DAYS: 'off' })], [3, 7, null]);
  assert.equal(earliestEntryDay('2026-11-27', null), '');
  const type = { fields: [{ key: 'litres', label: 'Quantity', type: 'number' }, { key: 'tolerance', label: 'Tolerance', type: 'number', optional: true }] };
  assert.throws(() => validateFields(type, { litres: 0 }), /Quantity must be more than zero\./);
  assert.throws(() => validateFields(type, { litres: -5 }), /Quantity cannot be negative\./);
  assert.deepEqual(validateFields(type, { litres: 10, tolerance: 0 }), { litres: 10, tolerance: 0 });

  const { openDieselDatabase } = await import('../../data/database.mjs');
  const { createEntryStore } = await import('./entry-store.mjs'), { randomUUID } = await import('node:crypto'), { businessDay } = await import('./entry-rules.mjs');
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db), maker = { id: 'Jayant-site', site: 'Jayant', profile: 'entry-0', name: 'Site' };
  const today = businessDay(), back = days => new Date(Date.parse(today) - days * 864e5).toISOString().slice(0, 10);
  const indent = day => store.write(randomUUID(), maker, { type: 'E1', rev: 0, day, action: 'Save draft', data: { litres: 100, requiredBy: 2 } });
  assert.equal(indent(back(3)).day, back(3), 'three days back is allowed');
  // For now every entry opens back to 20-12-2026 (ENTRIES_FROM); the three-day limit returns when that is cleared.
  assert.equal(earliestEntryDay('2026-12-30'), '2026-12-20'); assert.equal(entryDayMin('2026-12-30', { type: 'E11', rev: 0, day: '2026-12-30' }), '2026-12-20');
  assert.equal(indent('2026-12-20').day, '2026-12-20', 'the opened day is allowed');
  assert.throws(() => indent('2026-12-19'), /Choose a date from 20-12-2026 to today\. Older dates are not allowed\./);
  assert.throws(() => indent(back(-1)), /today’s business date or an earlier date/);
  db.close();
});

test('downloads carry the form fields and the creation time, and a printed record carries only its details', async () => {
  const { entryExportRows, entryCsvRows } = await import('./entry-register.mjs');
  const { detailPage } = await import('./entry-page.mjs');
  const order = { ...row('E2', '2026-11-20', 'Posted', { litres: 500, value: 57622, supplier: 'S' }), id: 'po', number: 'CMLL/CMP/PO/26-27/001' };
  const schedule = { ...row('E4', '2026-11-27', 'Posted', { supplier: 'SANDEEP GASOLENES', balance: 200, order: 'x' },
    { po: 'po', deliveryDate: '2026-11-28', deliveryLocation: 'CMPL Chandrapur', deliveryAddress: 'Chandrapur', item: 'Diesel', litres: 300, vehicleNo: 'MH34BZ4330', transporter: 'ASHOK ROADWAYS' }),
    number: 'E4-JAY-2026-0001', created: '2026-11-27T11:10:00.000Z', createdBy: 'SIDDHARTH HOONKA' };
  const indent = { ...row('E1', '2026-11-27', 'Posted', { sanctioned: 5555, stock: { 'Tank and bowser stock (L)': 9 } }, { litres: 5000, unit: 'Litre', priority: 'Normal', requiredBy: 2 }), id: 'in', number: 'CMLL/JOC/IND/26-27/001', created: '2026-11-27T11:10:00.000Z' };
  const one = entryExportRows([schedule], [schedule, order]);
  assert.deepEqual(one[0], ['Document', 'Posting Date', 'Status', 'Site', 'Purchase order', 'Location', 'Expected Delivery Date', 'Delivery location', 'Item name', 'DSL Qty (L)', 'Vehicle No.', 'Transporter', 'Creation Date', 'Creation Time', 'Created By']);
  assert.deepEqual(one[1], ['E4-JAY-2026-0001', '27-11-2026', 'Posted', 'Jayant', 'CMLL/CMP/PO/26-27/001', '', '28-11-2026', 'CMPL Chandrapur', 'Diesel', 300, 'MH34BZ4330', 'ASHOK ROADWAYS', '27-11-2026', '04:40 PM', 'SIDDHARTH HOONKA']);
  const indents = entryExportRows([indent]);
  assert.ok(indents[0].includes('Sanction quantity') && indents[1].includes(5555) && indents[0].includes('Status'));
  assert.ok(!JSON.stringify(indents).includes('Tank and bowser stock'), 'no site stock in a download');
  const mixed = entryCsvRows([schedule, indent], [schedule, indent, order]);
  assert.deepEqual(mixed[0], ['Document', 'Entry', 'Site', 'Posting Date', 'Status', 'Details', 'Creation Date', 'Creation Time', 'Created By']);
  assert.match(mixed[1][5], /^Purchase order: CMLL\/CMP\/PO\/26-27\/001; Expected Delivery Date: 28-11-2026; .*Transporter: ASHOK ROADWAYS$/);
  assert.ok(!JSON.stringify(mixed).includes('balance') && !JSON.stringify(mixed).includes('{'), 'no worked-out results and no raw data');

  const page = detailPage({ ...actor, profile: roleKey('Procurement Executive') }, schedule, [schedule, order], [{ action: 'Approve', actor: 'Asha', stamp: '2026-11-27T11:12:00.000Z' }], null);
  assert.match(page, /<div class="print-only print-head"><h1>Delivery \/ Diversion Schedule · E4-JAY-2026-0001<\/h1>\s*<p>Created on 27-11-2026 04:40 PM IST by SIDDHARTH HOONKA<\/p>\s*<p class="print-approval">/);
  // The approval prints in the head, so it is on the first page however long the form is.
  assert.match(page, /<p class="print-approval">Approved by Asha · 27-11-2026 04:42 PM IST<\/p><\/div>/);
  assert.ok(!page.includes('print-foot'));
  assert.match(page, /<p class="record-back">/);
});

test('the shared workspace styles leave a master form’s field hints under their boxes', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('./assets/workspace.css', import.meta.url), 'utf8');
  // Master pages load this file too; a rule here once pinned every hint to the bottom of the screen.
  assert.doesNotMatch(css, /\.field-hint\s*\{[^}]*position:\s*fixed/);
  assert.doesNotMatch(css.replace(/@media print \{[^\n]*\n/g, ''), /\.field-hint/);
});

test('Fuel Issued shows second fillings in a shift for review', () => {
  const rows = [row('E11', '2026-11-23', 'Posted', { litres: 300 }, { shift: 'Morning', vehicle: 'V-335' }),
    { ...row('E11', '2026-11-23', 'Posted', { litres: 120, secondFill: { reason: 'Tank top-up after breakdown', earlier: 'CMLL/VFI/JOC/26-27/00001', earlierLitres: 300, count: 2 } }, { shift: 'Morning', vehicle: 'V-335' }), id: 'second' }];
  const figures = dashboardFigures(rows, { from: '2026-11-18', to: '2026-11-27' });
  assert.equal(figures.issue.secondFills, 1);
  const html = dashboardPage(actor, rows, { tab: 'issue', from: '2026-11-18', to: '2026-11-27' }, { sites: [['Jayant', 'Jayant OC']], site: 'all', today: '2026-11-27' });
  assert.match(html, /<div class="kpi warn" data-dash-item="Second Fillings">[^]*?Second Fillings[^]*?<strong class="kpi-value">1<\/strong>/);
  assert.match(html, /<section class="dash-card span-3 exception" data-dash-item="Second Fillings in a Shift"><header><h2>Second Fillings in a Shift<\/h2>/);
  assert.ok(html.includes('CMLL/VFI/JOC/26-27/00001 · 300 L') && html.includes('Tank top-up after breakdown'));
});

test('the Dashboard reads money in ₹, lakh or crore and litres in L or KL as chosen, and its bars open their records', async () => {
  const { dashboardPage } = await import('./dashboard-page.mjs');
  const grn = (id, site, day, litres, value) => ({ id, type: 'E7', site, day, rev: 1, status: 'Posted', number: 'G' + id, data: {}, result: { accepted: litres, received: litres, value, invoiceLitres: litres, shortage: 0, supplier: 'RELIANCE' } });
  const rows = [grn('1', 'Majri', '2026-12-01', 25000, 2500000), grn('2', 'Sasti', '2026-12-01', 12000, 1250000)];
  const actor = { site: 'Majri', name: 'A', profile: 'admin', id: 'a', businessDay: '2026-12-15' };
  const draw = query => dashboardPage(actor, rows, query, { sites: [['Majri', 'Majri OC'], ['Sasti', 'Sasti OC']], site: 'all', today: '2026-12-15', movements: [] });
  assert.match(draw({ money: 'cr' }), /<b class="kpi-worth">₹ 0\.38 Cr<\/b>/);
  assert.match(draw({ money: 'rs' }), /₹ 37,50,000/);
  assert.match(draw({ lit: 'l' }), /37,000<small>L<\/small>/);
  const page = draw({});
  assert.match(page, /class="chart-bar shade-0"[^]*class="chart-bar shade-1"/, 'bars stack by site');
  assert.match(page, /<a href="\/entries\/type\/E7\?from=2026-12-01&amp;to=2026-12-01&amp;sites=all"/, 'a bar opens that day’s GRNs');
  // The Charts (Daily / Weekly / Monthly) switch is gone from the bar; the group still works from the address.
  assert.doesNotMatch(page, /aria-label="Charts"/);
  assert.match(draw({ tab: 'stock', group: 'week' }), /end of each week/);
});

test('Diesel Opening is the stock at the start of the period and comes first on the Overview', () => {
  const movements = [{ site: 'Jayant', storage: 'JCS 1', qty: 20000, date: '2026-11-10' }, { site: 'Jayant', storage: 'JCS 1', qty: -800, date: '2026-11-17' },
    { site: 'Sasti', storage: 'T9', qty: 1200, date: '2026-11-20' }];
  const figures = dashboardFigures([], { from: '2026-11-18', to: '2026-11-27' }, { movements });
  assert.equal(figures.overview.opening, 19200);
  assert.equal(figures.overview.closing, 20400);
});

test('the Overview shows the value of each quantity under it, and opening + received - issued = closing in litres and rupees', async () => {
  const { transferStock } = await import('./transfer-stock.mjs');
  const { useOpenings } = await import('./transfer-stock.mjs');
  // 10,000 L brought from the old software inside the period at 100; 5,000 L received at 110 plus freight 2; 11,000 L issued, oldest first.
  const lots = [{ ref: 'Opening', date: '2026-12-01', rate: 100, take: 10000 }, { ref: 'G1', date: '2026-12-05', rate: 112, take: 1000 }];
  const docs = [
    { ...row('E7', '2026-12-05', 'Posted', { accepted: 5000, received: 5000, value: 550000, landedRate: 112, landedCost: 560000 }, { receivingSite: 'Majri OC', storage: [{ storage: 'MCS', litres: 5000 }] }), site: 'Majri', number: 'G1', created: '2026-12-05T01:00:00Z' },
    { ...row('E11', '2026-12-10', 'Posted', { litres: 11000, lots, value: 1112000 }, { location: 'Majri OC', storage: 'MCS', litres: 11000 }), site: 'Majri', number: 'F1', created: '2026-12-10T01:00:00Z' },
  ];
  const movements = [];
  useOpenings(() => [{ site: 'Majri', storage: 'MCS', date: '2026-12-01', litres: 10000, rateLitre: 100 }]);
  try { transferStock(docs, { log: movements }); } finally { useOpenings(() => []); }
  const range = { from: '2026-11-23', to: '2026-12-22' }, o = dashboardFigures(docs, range, { movements }).overview;
  assert.deepEqual([o.opening, o.received, o.issued, o.closing], [10000, 5000, 11000, 4000], 'an opening entered inside the period is opening stock');
  assert.deepEqual([o.openingValue, o.receivedValue, o.issuedValue, o.closingValue], [1000000, 560000, 1112000, 448000]);
  assert.equal(o.opening + o.received - o.issued, o.closing);
  assert.equal(o.openingValue + o.receivedValue - o.issuedValue, o.closingValue);
  // From the next period on, the opening is the closing of the one before.
  const next = dashboardFigures(docs, { from: '2026-12-23', to: '2026-12-31' }, { movements }).overview;
  assert.deepEqual([next.opening, next.openingValue, next.openingBroughtIn], [4000, 448000, false]);
  // An opening entered after the period is not in it.
  assert.equal(dashboardFigures(docs, { from: '2026-11-01', to: '2026-11-30' }, { movements }).overview.opening, 0);
  const html = dashboardPage({ id: 'u', site: 'Majri', name: 'U' }, docs, range, { sites: [['Majri', 'Majri OC']], site: 'all', today: '2026-12-22', movements });
  for (const [label, shown] of [['Diesel Opening', '₹ 10.00 lakh'], ['Diesel Received', '₹ 5.60 lakh'], ['Diesel Issued', '₹ 11.12 lakh'], ['Closing Stock', '₹ 4.48 lakh']])
    assert.match(html, new RegExp('data-dash-item="' + label + '"[^]*?</strong><b class="kpi-worth">' + shown + '</b>'), label);
});

test('days of cover divides by the days since the first fuel issue, not by days before Diesel was in use', () => {
  const issue = (day, litres) => ({ ...row('E11', day, 'Posted', { litres }), id: day });
  const movements = [{ site: 'Jayant', storage: 'B1', qty: 10000, date: '2026-11-01' }], range = { from: '2026-11-23', to: '2026-12-22' };
  assert.equal(dashboardFigures([issue('2026-12-20', 1000), issue('2026-12-21', 1000), issue('2026-12-22', 1000)], range, { movements }).overview.daysOfCover, 10);
  const older = dashboardFigures([issue('2026-11-01', 500), issue('2026-12-22', 3000)], range, { movements });
  assert.deepEqual([older.issue.issueDays, older.overview.daysOfCover], [30, 100], 'in use before the period: every day of it counts');
});

test('every role sees the same Dashboard figures; what a role may not open is shown without a link', () => {
  const rows = [{ ...row('E7', '2026-12-05', 'Posted', { accepted: 20000, value: 1800000, invoiceLitres: 20100, shortage: 100 }), id: 'g1', number: 'CMLL/GRN/JOC/26-27/00001' },
    { ...row('E11', '2026-12-06', 'Posted', { litres: 8000 }), id: 'f1' }];
  const draw = (tab, open) => dashboardPage({ site: 'Jayant', name: 'CMD', id: 'c' }, rows, { tab, from: '2026-12-01', to: '2026-12-22' },
    { sites: [['Jayant', 'Jayant OC']], site: 'all', today: '2026-12-22', mayOpenType: () => open, mayOpenEntry: () => open });
  for (const open of [true, false]) {
    const html = draw('overview', open);
    assert.match(html, /20\.0<small>KL<\/small>[^]*8\.0<small>KL<\/small>/);
    assert.match(html, /<b>Shortage 100 L<\/b>/);
    assert.equal(/href="[^"]*\/entries\/type\/E(7|11)\?/.test(html), open, 'links to the registers only for a role that opens them');
    const list = draw('receive', open);
    assert.match(list, /CMLL\/GRN\/JOC\/26-27\/00001/);
    assert.equal(list.includes('href="/entries/record/g1"'), open);
    assert.doesNotMatch(html + list, /href="null"/);
  }
});
