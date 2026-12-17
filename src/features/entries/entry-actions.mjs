import { esc } from './entry-shell.mjs';
import { mayStartEntry, newEntryPath } from './entry-creation.mjs';

export function newEntryLink(actor, module, className = 'primary') {
  // A Delivery / Diversion Schedule is made by Pulse when its PO is approved, so it has no New entry.
  if (module.id === 'E4') return '';
  if (!mayStartEntry(actor,module)) return `<form class="entry-new-action" method="post" action="/entries/start/${module.id}"><button class="${className}" title="Start a new ${esc(module.name)}">New entry</button></form>`;
  return `<a class="${className}" href="${newEntryPath(actor, module)}" title="Start a new ${esc(module.name)}">New entry</a>`;
}

export function indentEntryActions(actor, module) {
  return `<div class="entry-actions">${newEntryLink(actor, module)}</div>`;
}
