import { esc } from './entry-shell.mjs';
import { newEntryLink } from './entry-actions.mjs';
import { icons, workspaceFor } from './workspace-map.mjs';
import { byId } from './catalog.mjs';

// The page heading of the Workspace and All entries: the title, how many modules are open, and the filter beside it.
export function moduleHeading(actor, title) {
  const list = workspaceFor(actor), modules = list.reduce((sum, category) => sum + category.modules.length, 0);
  return `<div class="ws-heading ws-heading-bar"><div class="ws-title"><h1>${esc(title)}</h1>${modules ? `<p>${modules} module${modules === 1 ? '' : 's'} in ${list.length} area${list.length === 1 ? '' : 's'}</p>` : ''}</div>
    ${modules ? `<label class="master-filter ws-filter"><span class="sr-only">Filter entries</span><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" id="workspace-filter" placeholder="Filter entries…" autocomplete="off" hidden></label>` : ''}</div>`;
}

export function entryModuleCards(actor,{newEntries=true}={}) {
  const list=workspaceFor(actor);
  const card=module=>`<div class="ws-card" data-name="${esc(module.name.toLowerCase()+' '+module.about.toLowerCase())}"><a class="ws-card-open" href="${esc(module.href)}" title="${esc(module.about)}">
    <span class="ws-icon">${icons.module}</span><span class="ws-text"><b>${esc(module.name)}</b><small>${esc(module.about)}</small></span></a>
    ${newEntries&&(!module.report||module.entry)?`<div class="ws-card-actions">${newEntryLink(actor,module.entry?byId[module.entry]:module,'ws-new')}</div>`:''}</div>`;
  return list.length?`<div class="ws-board">${list.map(category=>`<section class="ws-group cat-${category.id} ws-span-${Math.min(4,category.modules.length)}" id="cat-${category.id}"><h2><span class="ws-icon small">${icons[category.icon]}</span>${esc(category.name)}</h2>
      <div class="ws-cards">${category.modules.map(card).join('')}</div></section>`).join('')}</div>
    <p class="master-cards-none" id="workspace-none" hidden>No entry matches that filter.</p>`
    :'<p class="empty">No entry is open to your role at this site.</p>';
}
