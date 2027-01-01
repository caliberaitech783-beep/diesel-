import { esc } from './entry-shell.mjs';
import { entryCreationContext, mayStartEntry, newEntryPath } from './entry-creation.mjs';

export function newEntryLink(actor, module, className = 'primary') {
  // A Delivery / Diversion Schedule is made by Pulse when its PO is approved, so it has no New entry.
  if (module.id === 'E4') return '';
  if (!mayStartEntry(actor,module)) return `<form class="entry-new-action" method="post" action="/entries/start/${module.id}"><button class="${className}" title="Start a new ${esc(module.name)}">New entry</button></form>`;
  return `<a class="${className}" href="${newEntryPath(actor, module)}" title="Start a new ${esc(module.name)}">New entry</a>`;
}

// On a saved record: a blank form of the same module, by the button or Ctrl + A (assets/workspace-shell.js). Only for
// someone who may start one; the start route picks the role it is made in.
export const newEntryTool = (actor, module) => module.id === 'E4' || !entryCreationContext(actor, module) ? ''
  : `<form class="page-tool-form" method="post" action="/entries/start/${module.id}"><button class="page-tool" data-new-entry title="Start a new ${esc(module.name)} (Ctrl + A)" aria-keyshortcuts="Control+A">+ New entry</button></form>`;

export function indentEntryActions(actor, module) {
  return `<div class="entry-actions">${newEntryLink(actor, module)}</div>`;
}
