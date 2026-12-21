export const dieselMenus = ['Dashboard', 'Workspace', 'All entries', 'Master', 'Master Data', 'My approvals', 'My alerts', 'Reports', 'Administration'];
export const hasDieselPolicy = profile => Object.hasOwn(profile || {}, 'dieselAccess');
const selection = raw => [...new Set((Array.isArray(raw) ? raw : []).filter(menu => dieselMenus.includes(menu)))];
export function permittedMenus(profile, view) {
  if (!hasDieselPolicy(profile)) return [...dieselMenus];
  if (profile.dieselAccess !== true) return [];
  return selection(profile[view === 'mobile' ? 'dieselMobileAccess' : 'dieselDesktopAccess']);
}
export const apiMenus = profile => [...new Set([...permittedMenus(profile, 'desktop'), ...permittedMenus(profile, 'mobile')])];

export function menuForUrl(value) {
  const url = new URL(String(value).replaceAll('&amp;', '&'), 'https://diesel.invalid');
  const path = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/';
  if (path === '/' && !url.searchParams.has('master')) return null;
  if (path === '/entries/shell-parts.html') return null;
  if (path === '/entries/dashboard' || path.startsWith('/entries/dashboard/')) return 'Dashboard';
  if (path === '/entries/workspace') return 'Workspace';
  if (/^\/entries\/(stock-statement|ledger|reports|stock-movement-dump|payment-advice-report)([/.]|$)/.test(path)) return 'Reports';
  if (/^\/entries\/approvals([/.]|$)/.test(path) || /^\/(indent|po|payment)-approvals([/.]|$)/.test(path)) return 'My approvals';
  if (/^\/entries\/alerts([/.]|$)/.test(path)) return 'My alerts';
  if (/^\/(indent|po|payment|iut)-approvers([/.]|$)/.test(path) || /^\/(summary-recipients|payment-groups)([/.]|$)/.test(path)) return 'Administration';
  if (path === '/workspace/role') return 'All entries';
  if (path === '/entries' || path.startsWith('/entries/')) return 'All entries';
  if (/^\/(master-data|master-insights|pulse-masters)([/.]|$)/.test(path) || /^\/api\/(master-data|master-insights)([/.]|$)/.test(path)) return 'Master Data';
  if (path.startsWith('/masters-workspace')) return 'Master Data';
  if (path === '/' && url.searchParams.has('master') || path === '/records' || path.startsWith('/api/masters') || path.startsWith('/item-directory')) return 'Master';
  return 'unassigned';
}

const destinations = {'Dashboard':'/entries/dashboard','Workspace':'/entries/workspace','All entries':'/entries','Master':'/?master=item-master','Master Data':'/master-data','My approvals':'/entries/approvals','My alerts':'/entries/alerts','Reports':'/entries/reports','Administration':'/indent-approvers'};
export const dieselLanding = profile => apiMenus(profile).map(menu => destinations[menu]).find(Boolean);

// The API enforces the union of desktop/mobile menus. Responsive menu links
// follow their own selection, matching Pulse's two-view permission model.
export function decorateDieselMenus(html, profile) {
  if (!hasDieselPolicy(profile)) return html;
  const desktop = permittedMenus(profile, 'desktop'), mobile = permittedMenus(profile, 'mobile');
  const styles = dieselMenus.map((menu, index) => {
    const selector = `[data-diesel-menu="${index}"]`;
    return `${!desktop.includes(menu) ? `@media(min-width:701px){${selector}{display:none!important}}` : ''}${!mobile.includes(menu) ? `@media(max-width:700px){${selector}{display:none!important}}` : ''}`;
  }).join('');
  const tagged = html.replace(/<a\b([^>]*\bhref="([^\"]*)"[^>]*)>/gi, (tag, attributes, href) => {
    if (!href.startsWith('/') || href.startsWith('//')) return tag;
    const index = dieselMenus.indexOf(menuForUrl(href));
    return index < 0 ? tag : `<a data-diesel-menu="${index}"${attributes}>`;
  });
  const style = `<style id="diesel-menu-access">${styles}</style>`;
  return tagged.includes('</head>') ? tagged.replace('</head>', `${style}</head>`) : style + tagged;
}

export function installDieselMenuAccess(app, {verifySession}) {
  app.use(async (request, response, next) => {
    const path = request.path;
    if (path === '/login' || path === '/sign-in.css' || path.startsWith('/api/sign-in/') || path === '/api/sign-out' || path.startsWith('/telegram/') || path.includes('/assets/')) return next();
    try {
      const profile = (await verifySession(request))?.profile;
      if (!hasDieselPolicy(profile)) return next();
      const menu = menuForUrl(request.originalUrl);
      if (profile.dieselAccess !== true || (menu && !apiMenus(profile).includes(menu))) {
        return response.status(403).send('Your Pulse administrator has not enabled this Diesel menu for your account. Ask them to update Users & employees → Diesel.');
      }
      const send = response.send.bind(response);
      response.send = body => send(typeof body === 'string' && /<(?:!doctype|html|head|template)\b/i.test(body) ? decorateDieselMenus(body, profile) : body);
      next();
    } catch (error) { next(error); }
  });
}
