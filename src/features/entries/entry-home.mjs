// The site an entry belongs to. A Vehicle fuel issue, an Internal Transfer and a Stock Journal name their Location on the
// form, where their diesel moves, and an Inter Unit Transfer the site that asks for it; so they are filed, listed and numbered under that site, whichever site the
// person's login was working in when they saved.
import { storeSite } from './branch-vouchers.mjs';
import { entrySites } from './entry-sites.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { copyEntries } from './clear-sample-entries.mjs';

const placeKey = { E11: 'location', E25: 'location', E20: 'place', E22: 'location', E19: 'fromSite' };
// Every other entry takes its site from what it is made from or from the site picked on its form, in routes.mjs: a schedule,
// Material In and GRN from the purchase order, a bill from its GRN, a payment from its references, a voucher from its Location.
export const filedByWriter = ['E1', 'E2', 'E3', 'E4', 'E7', 'E8', 'E9', 'E18', 'E21', 'E23', 'E24'];
export const homedTypes = Object.keys(placeKey);

// The site of the Location on the form; the site it is filed under now when it names none, or none Diesel knows.
export function homeSite(doc) {
  const place = placeKey[doc?.type] && doc.data?.[placeKey[doc.type]];
  if (!place || canonicalSite(place) === canonicalSite(doc.site)) return doc.site;
  return entrySites.some(row => row.site === place || canonicalSite(row.name) === canonicalSite(place)) ? storeSite(place) : doc.site;
}

// Entries posted before this rule are moved once to the site on their form, with a backup first. Their numbers, stock,
// amounts and vouchers stay as they are. Drafts are filed when they are posted.
export function refileOnce(db, log = console.log) {
  const key = 'file-under-form-location-with-iut-2026-12-23';
  db.exec('CREATE TABLE IF NOT EXISTS entry_review_cleanups(key TEXT PRIMARY KEY, at TEXT NOT NULL, deleted INTEGER NOT NULL, kept INTEGER NOT NULL)');
  if (db.prepare('SELECT 1 FROM entry_review_cleanups WHERE key=?').get(key)) return null;
  const moved = db.prepare('SELECT document FROM entry_review_docs').all().map(row => JSON.parse(row.document))
    .filter(doc => placeKey[doc.type] && !['Draft', 'Returned'].includes(doc.status) && homeSite(doc) !== doc.site);
  if (moved.length) copyEntries(db, 'before-site-correction');
  db.exec('BEGIN IMMEDIATE');
  try {
    const save = db.prepare('UPDATE entry_review_docs SET document=? WHERE id=?');
    for (const doc of moved) save.run(JSON.stringify({ ...doc, site: homeSite(doc), filedFrom: doc.site }), doc.id);
    db.prepare('INSERT INTO entry_review_cleanups VALUES(?,?,0,?)').run(key, new Date().toISOString(), moved.length);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  log('Entries moved to the site on their form: ' + moved.length + moved.map(doc => '\n' + doc.number + ': ' + doc.site + ' → ' + homeSite(doc)).join(''));
  return moved.length;
}
