import { page } from './entry-shell.mjs';
import { entryModuleCards, moduleHeading } from './entry-module-cards.mjs';

export function allEntriesPage(actor) {
  return page('All entries',actor,'','/entries',entryModuleCards(actor,{newEntries:false}),moduleHeading(actor,'All entries'));
}
