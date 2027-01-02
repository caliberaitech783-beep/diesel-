import { treasuryListed, waitingPath as treasuryHome } from '../payment-advice/treasury-people.mjs';
import { fullAccessLogins } from '../sign-in/full-access.mjs';
import { reportViewer } from '../diesel-reports/report-viewers.mjs';
import { reportAccess } from '../diesel-reports/report-access.mjs';
export const dieselMenus = ['Dashboard', 'Workspace', 'All entries', 'Master', 'Master Data', 'My approvals', 'My alerts', 'Reports', 'Administration'];
// Each main menu can be narrowed to some of its parts: a module, a report, a master or an approver page.
// A part is kept as "Menu › Part". A menu ticked with none of its parts keeps all of them, so older accounts lose nothing.
export const dieselParts = {
  'All entries': ['Diesel indent', 'Purchase order', 'Payment advice', 'Delivery / Diversion Schedule', 'Material In/Gate Entry', 'GRN & Department Inspection',
    'Inter Unit Transfer', 'Internal Transfer', 'Stock Journal', 'Inventory opening', 'Vehicle fuel issue', 'Purchase bill', 'Freight bill', 'Debit note', 'Voucher'],
  Reports: ['Stock Statement', 'Ledger', 'Stock Movement Dump', 'Payment Advice Report'],
  Master: ['Item Master', 'Account Master', 'Bank Master', 'Company Master', 'Cost Centre Master', 'Storage Location Master', 'Route Wise Diesel Master', 'Driver Master',
    'Tax Master (TDS)', 'Location Master', 'GST Master', 'Depot Master', 'Rate Master', 'Approval Limit Master', 'Shift Master', 'Document Type Master'],
  Administration: ['Indent approvers', 'PO approvers', 'Payment approvers', 'GRN approvers', 'Rate approvers', 'IUT approvers', 'Summary recipients', 'Payment groups'],
};
export const partKey = (menu, part) => menu + ' › ' + part;
const allParts = new Set(Object.entries(dieselParts).flatMap(([menu, parts]) => parts.map(part => partKey(menu, part))));
const entryTypes = { E1: 'Diesel indent', E2: 'Purchase order', E3: 'Payment advice', E4: 'Delivery / Diversion Schedule', E18: 'Material In/Gate Entry', E7: 'GRN & Department Inspection',
  E19: 'Inter Unit Transfer', E20: 'Internal Transfer', E22: 'Stock Journal', E11: 'Vehicle fuel issue', E25: 'Vehicle fuel issue', E8: 'Purchase bill', E9: 'Freight bill', E23: 'Debit note', E21: 'Voucher', E24: 'Voucher' };
const masterSlugs = { 'item-master': 'Item Master', 'account-master': 'Account Master', 'bank-master': 'Bank Master', 'cmll-master': 'Company Master', 'cost-centre-vehicle-master': 'Cost Centre Master',
  'storage-location-master': 'Storage Location Master', 'route-wise-diesel-master': 'Route Wise Diesel Master', 'driver-master': 'Driver Master', 'tax-master-tds': 'Tax Master (TDS)',
  'location-master': 'Location Master', 'gst-master': 'GST Master', 'supplier-depot-master': 'Depot Master', 'diesel-rate-master': 'Rate Master', 'approval-limit-master': 'Approval Limit Master',
  'shift-master': 'Shift Master', 'document-type-master': 'Document Type Master' };
// A record's type for /entries/record/:id links. Each workspace's entries router adds the lookup of its own store when it
// opens; Diesel keeps two workspaces, so every one is asked. One lookup alone answered for the workspace opened last,
// and the rights of the other's records were not known.
let recordTypes = [];
export const setRecordTypeLookup = lookup => { recordTypes = typeof lookup === 'function' ? [lookup, ...recordTypes.filter(kept => kept !== lookup)].slice(0, 8) : []; };
const recordType = id => {
  for (const lookup of recordTypes) { try { const type = lookup(id); if (type) return type; } catch { /* that workspace is closed */ } }
  return undefined;
};

// The part of a menu a URL opens, or null when it opens the menu as a whole (lists, lookups and the like).
export function partForUrl(value) {
  const url = new URL(String(value).replaceAll('&amp;', '&'), 'https://diesel.invalid');
  const path = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/';
  let match;
  const entry = type => entryTypes[String(type).replace(/[A-C]$/, '').toUpperCase()] ?? (/^E10/i.test(type) ? 'Vehicle fuel issue' : undefined);
  if ((match = path.match(/^\/entries\/(?:type|new|start)\/(E\d+[A-C]?)/i))) { const part = entry(match[1]); return part ? partKey('All entries', part) : null; }
  if ((match = path.match(/^\/entries\/(?:record|approval|bank-file|accounting|delivery-schedule|freight-advice)\/([^/.]+)/))) { const type = recordType(match[1]), part = type && entry(type); return part ? partKey('All entries', part) : null; }
  if (/^\/entries\/(inventory-opening|opening-stock)([/.]|$)/.test(path)) return partKey('All entries', 'Inventory opening');
  if (/^\/entries\/fuel-issue([/.]|$)/.test(path)) return partKey('All entries', 'Vehicle fuel issue');
  if (/^\/entries\/material-in([/.]|$)/.test(path)) return partKey('All entries', 'Material In/Gate Entry');
  if (/^\/entries\/stock-statement([/.]|$)/.test(path)) return partKey('Reports', 'Stock Statement');
  if (/^\/entries\/(ledger|account-ledger|party-ledger)([/.]|$)/.test(path)) return partKey('Reports', 'Ledger');
  if (/^\/entries\/stock-movement-dump([/.]|$)/.test(path)) return partKey('Reports', 'Stock Movement Dump');
  // The other reports open with the tick of the report nearest to them, until Pulse has a tick for each.
  if ((match = path.match(/^\/entries\/report\/([a-z-]+)$/))) return Object.hasOwn(reportAccess, match[1]) ? partKey('Reports', reportAccess[match[1]]) : null;
  if (/^\/entries\/payment-advice-report([/.]|$)/.test(path)) return partKey('Reports', 'Payment Advice Report');
  if ((match = path.match(/^\/(indent|po|payment|grn|rate|iut)-approvers([/.]|$)/))) return partKey('Administration', { indent: 'Indent approvers', po: 'PO approvers', payment: 'Payment approvers', grn: 'GRN approvers', rate: 'Rate approvers', iut: 'IUT approvers' }[match[1]]);
  if (/^\/summary-recipients([/.]|$)/.test(path)) return partKey('Administration', 'Summary recipients');
  if (/^\/payment-groups([/.]|$)/.test(path)) return partKey('Administration', 'Payment groups');
  const slug = path === '/' ? url.searchParams.get('master') : path.match(/^\/api\/masters\/([^/]+)/)?.[1];
  if (slug && masterSlugs[slug]) return partKey('Master', masterSlugs[slug]);
  return null;
}
// The parts a selection allows in one menu: those ticked, or every part when the menu is ticked with none of its parts.
export function allowedParts(selection, menu) {
  const parts = (dieselParts[menu] ?? []).map(part => partKey(menu, part)), chosen = parts.filter(key => selection.includes(key));
  return chosen.length ? chosen : selection.includes(menu) ? parts : [];
}
export const partAllowed = (selection, key) => !key || allowedParts(selection, key.split(' › ')[0]).includes(key);
// Create, Edit and Delete for a part: kept as "Menu › Part › Create" and so on. A selection with no such keys at all
// comes from before they existed, and keeps every action on the parts it may open.
export const dieselActions = ['Create', 'Edit', 'Delete'];
const actionKey = /^(.+ › .+) › (Create|Edit|Delete)$/;
export function actionAllowed(selection, part, action) {
  if (!part) return true;
  if (!partAllowed(selection, part)) return false;
  if (!selection.some(key => actionKey.test(key))) return true;
  return selection.includes(part + ' › ' + action);
}
export const actionRefusal = (part, action) => 'You do not have the right to ' + action.toLowerCase() + ' in ' + part.split(' › ').slice(1).join(' › ') + '. Ask your Pulse administrator to update Users & employees → Diesel.';
// The action a request takes on a part, or null for reading it.
export function actionForRequest(method, value) {
  const path = new URL(String(value), 'https://diesel.invalid').pathname;
  if (/^\/entries\/(new|start)\//.test(path)) return 'Create';
  if (method === 'POST' && /^\/entries\/record\/[^/]+\/(edit|close)$/.test(path)) return 'Edit';
  if (method === 'POST' && /^\/entries\/record\/[^/]+\/delete$/.test(path)) return 'Delete';
  if (/^\/api\/masters\/[^/]+\/records\/?$/.test(path) && method === 'POST') return 'Create';
  if (/^\/api\/masters\/[^/]+\/records\/[^/]+$/.test(path) && (method === 'PUT' || method === 'PATCH')) return 'Edit';
  if (/^\/api\/masters\/[^/]+\/records\/[^/]+\/delete$/.test(path) && method === 'POST') return 'Delete';
  return null;
}


// A list with no action key at all is read as an older account with every action, so this one carries a key of no module.
// The Treasury people see the whole Payment advice section, view only: the Workspace with its Payment advice card, every
// advice and voucher, the To pay list and the Payment Advice Report.
const treasuryMenus = ['Workspace', 'All entries', partKey('All entries', 'Payment advice'), partKey('All entries', 'Voucher'), 'All entries › (view only) › Edit', 'Reports', partKey('Reports', 'Payment Advice Report')];
export const hasDieselPolicy = profile => Object.hasOwn(profile || {}, 'dieselAccess');
const selection = raw => {
  const known = key => dieselMenus.includes(key) || allParts.has(key) || (actionKey.test(key) && allParts.has(key.replace(actionKey, '$1')));
  const list = [...new Set((Array.isArray(raw) ? raw : []).filter(known))];
  // Ticking a part opens its menu as well.
  for (const key of [...list]) {
    const part = key.replace(actionKey, '$1'), menu = key.split(' › ')[0];
    if (part !== key && !list.includes(part)) list.push(part);
    if (allParts.has(part) && !list.includes(menu)) list.push(menu);
  }
  return list;
};
// The people the owner gave the Edit right of Vehicle fuel issue here (2 January 2027): it opens Scan & Review, Pending for
// Posting and the posted cards. Their site stays the one in entries/site-lock.mjs, and the module must be theirs in Pulse.
const fuelEditLogins = ['sonukumarsharma', 'shubhampandey', 'abhishekchaturvedi', 'maheshwarsethi', 'sanjaykumarsharma'], fuelIssuePart = partKey('All entries', 'Vehicle fuel issue');
const withFuelEdit = (profile, list) => {
  if (!fuelEditLogins.includes(String(profile.login ?? '').trim().toLowerCase()) || !partAllowed(list, fuelIssuePart)) return list;
  // A list with no action keys already has every action; one key added to it would take the others away.
  return actionAllowed(list, fuelIssuePart, 'Edit') ? list : [...list, fuelIssuePart + ' › Edit'];
};
// These people see on a phone every menu ticked for them in Pulse for the computer too (owner, 2 January 2027). No page is
// added: the server already opens what is ticked for either view, and only the links were missing on the phone.
const phoneAsComputer = ['tangillkalyan'];
const ticksOf = (profile, view) => {
  const desktop = profile.dieselDesktopAccess, mobile = profile.dieselMobileAccess;
  if (view !== 'mobile') return desktop;
  return phoneAsComputer.includes(String(profile.login ?? '').trim().toLowerCase()) ? [...(Array.isArray(mobile) ? mobile : []), ...(Array.isArray(desktop) ? desktop : [])] : mobile;
};
export function permittedMenus(profile, view) {
  if (!hasDieselPolicy(profile)) return [...dieselMenus];
  if (profile.dieselAccess !== true) return [];
  // The Treasury people see Payment advice and the vouchers, and never make, edit or delete one, whatever is ticked for them.
  if (treasuryListed(profile)) return [...treasuryMenus];
  const chosen = withFuelEdit(profile, selection(ticksOf(profile, view)));
  // The people who see every report have the Reports menu with all its parts, ticked or not.
  const ticked = reportViewer(profile) ? [...new Set([...chosen, 'Reports', ...dieselParts.Reports.map(part => partKey('Reports', part))])] : chosen;
  // The people the owner gave full access may create, edit and delete in every module they can open, ticked or not.
  if (!fullAccessLogins.includes(String(profile.login ?? '').trim().toLowerCase())) return ticked;
  return [...new Set([...ticked, ...dieselMenus.flatMap(menu => allowedParts(ticked, menu)).flatMap(part => ['Create', 'Edit', 'Delete'].map(action => part + ' › ' + action))])];
}
export const apiMenus = profile => [...new Set([...permittedMenus(profile, 'desktop'), ...permittedMenus(profile, 'mobile')])];

export function menuForUrl(value) {
  const url = new URL(String(value).replaceAll('&amp;', '&'), 'https://diesel.invalid');
  const path = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/';
  if (path === '/' && !url.searchParams.has('master')) return null;
  if (path === '/entries/shell-parts.html') return null;
  if (path === '/entries/dashboard' || path.startsWith('/entries/dashboard/')) return 'Dashboard';
  if (path === '/entries/workspace') return 'Workspace';
  if (/^\/entries\/(stock-statement|ledger|account-ledger|reports?|stock-movement-dump|payment-advice-report|deleted-entries)([/.]|$)/.test(path)) return 'Reports';
  if (/^\/entries\/approvals([/.]|$)/.test(path) || /^\/(indent|po|payment|grn)-approvals([/.]|$)/.test(path)) return 'My approvals';
  if (/^\/entries\/alerts([/.]|$)/.test(path)) return 'My alerts';
  if (/^\/(indent|po|payment|grn|rate|iut)-approvers([/.]|$)/.test(path) || /^\/(summary-recipients|payment-groups)([/.]|$)/.test(path)) return 'Administration';
  if (path === '/workspace/role') return 'All entries';
  if (path === '/entries' || path.startsWith('/entries/')) return 'All entries';
  if (/^\/(master-data|master-insights|pulse-masters|hr-employee-master)([/.]|$)/.test(path) || /^\/api\/(master-data|master-insights)([/.]|$)/.test(path)) return 'Master Data';
  if (path.startsWith('/masters-workspace')) return 'Master Data';
  if (path === '/' && url.searchParams.has('master') || path === '/records' || path.startsWith('/api/masters') || path.startsWith('/item-directory')) return 'Master';
  return 'unassigned';
}

const destinations = {'Dashboard':'/entries/dashboard','Workspace':'/entries/workspace','All entries':'/entries','Master':'/?master=item-master','Master Data':'/master-data','My approvals':'/entries/approvals','My alerts':'/entries/alerts','Reports':'/entries/reports','Administration':'/indent-approvers'};
// The page a sign-in opens: the Dashboard, else the first menu this person has, in the menu's own order (never the order
// in which the menus were ticked in Pulse).
export const dieselLanding = profile => { const ticked = apiMenus(profile); return destinations[dieselMenus.find(menu => ticked.includes(menu))]; };

// The API enforces the union of desktop/mobile menus. Responsive menu links
// follow their own selection, matching Pulse's two-view permission model.
export function decorateDieselMenus(html, profile, pagePart = null) {
  if (!hasDieselPolicy(profile)) return html;
  const desktop = permittedMenus(profile, 'desktop'), mobile = permittedMenus(profile, 'mobile');
  // Where a link is taken off: on every screen, only on the wide one, or only on the narrow one ('' = shown on both).
  const offOn = (wide, narrow) => wide ? (narrow ? '' : 'mobile') : narrow ? 'desktop' : 'all';
  let tagged = html.replace(/<a\b([^>]*\bhref="([^\"]*)"[^>]*)>/gi, (tag, attributes, href) => {
    if (!href.startsWith('/') || href.startsWith('//')) return tag;
    const index = dieselMenus.indexOf(menuForUrl(href)), part = partForUrl(href);
    // A module, report, master or approver page this account may not open is taken off the page, with its card;
    // so is a New, Edit or Delete link for a part this account may not create in, edit or delete.
    const action = /^\/entries\/(new|start)\//.test(href) ? 'Create' : /#edit$/.test(href) ? 'Edit' : /#delete$/.test(href) ? 'Delete' : null;
    const may = list => action ? actionAllowed(list, part, action) : partAllowed(list, part);
    // The number of another module's record stays readable inside a record (the purchase order of a GRN), but is no link.
    const kept = /^\/entries\/record\/[^/#]+$/.test(href), menuAt = list => index < 0 || list.includes(dieselMenus[index]);
    const menuOff = kept ? '' : offOn(menuAt(desktop), menuAt(mobile));
    const partOff = part || kept ? offOn(may(desktop) && (!kept || menuAt(desktop)), may(mobile) && (!kept || menuAt(mobile))) : '';
    return `<a${index < 0 ? '' : ` data-diesel-menu="${index}"`}${menuOff ? ` data-diesel-menu-off="${menuOff}"` : ''}${partOff ? ` data-diesel-${kept ? 'locked' : 'off'}="${partOff}"` : ''}${attributes}>`;
  });
  // The heading over the approver pages goes with them.
  const headingOff = offOn(desktop.includes('Administration'), mobile.includes('Administration'));
  if (headingOff) tagged = tagged.replace('<p class="rail-label">Approvers &amp; Telegram</p>', `<p class="rail-label" data-diesel-off="${headingOff}">Approvers &amp; Telegram</p>`);
  const page = pagePart && pagePart.startsWith('All entries › ') ? ['Edit', 'Delete'].filter(action => !actionAllowed([...new Set([...desktop, ...mobile])], pagePart, action)) : [];
  // The hiding itself is in theme/assets/theme.css: the security policy refuses a <style> written into the page.
  return page.length ? tagged.replace(/<html\b/i, tag => `${tag} data-diesel-no="${page.join(' ').toLowerCase()}"`) : tagged;
}

export function installDieselMenuAccess(app, {verifySession}) {
  app.use(async (request, response, next) => {
    const path = request.path;
    if (path === '/login' || path === '/sign-in.css' || path.startsWith('/api/sign-in/') || path === '/api/sign-out' || path.startsWith('/telegram/') || path.includes('/assets/')) return next();
    try {
      const profile = (await verifySession(request))?.profile;
      if (!hasDieselPolicy(profile)) return next();
      const menu = menuForUrl(request.originalUrl);
      const part = partForUrl(request.originalUrl), action = actionForRequest(request.method, request.originalUrl), lookup = /^(GET|HEAD)$/.test(request.method) && part?.startsWith('Master › ') && !/^\/\?|^\/$/.test(request.path);
      // Masters stay readable as lookups for the forms; only their own page and changes to them follow the part ticks.
      if (profile.dieselAccess !== true || (menu && !apiMenus(profile).includes(menu)) || (part && !lookup && !partAllowed(apiMenus(profile), part))) {
        // A Treasury person who lands on a page outside Payment advice is taken to what waits for them.
        if (profile.dieselAccess === true && treasuryListed(profile) && request.method === 'GET' && request.accepts(['html', 'json']) === 'html' && request.path !== treasuryHome) return response.redirect(303, treasuryHome);
        return response.status(403).send('Your Pulse administrator has not enabled this Diesel menu for your account. Ask them to update Users & employees → Diesel.');
      }
      if (part && action && !actionAllowed(apiMenus(profile), part, action)) {
        const words = actionRefusal(part, action);
        return request.method === 'GET' ? response.status(403).send(words) : response.status(403).json({ error: words });
      }
      const send = response.send.bind(response);
      // Entry saves check Create against the document's own type, which only the entries router knows.
      request.dieselRights = apiMenus(profile);
      response.send = body => send(typeof body === 'string' && /<(?:!doctype|html|head|template)\b/i.test(body) ? decorateDieselMenus(body, profile, part) : body);
      next();
    } catch (error) { next(error); }
  });
}
