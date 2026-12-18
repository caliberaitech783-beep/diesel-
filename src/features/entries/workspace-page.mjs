// Diesel Workspace: every entry as a card under its category heading, in the order the work is done.
// Each card names the module, opens its register, and can start a new entry.
import { page } from './entry-shell.mjs';
import { entryModuleCards, moduleHeading } from './entry-module-cards.mjs';

export function workspacePage(actor) {
  return page('Workspace', actor, 'workspace', '/entries/workspace', entryModuleCards(actor), moduleHeading(actor, 'Workspace'));
}
