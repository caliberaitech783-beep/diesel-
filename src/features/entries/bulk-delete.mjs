// Bulk delete: the people named here tick several records in a records list and delete them together. Every record is
// deleted by the same rules as one deleted on its own (entry-store remove): one a later entry was made from, one of a
// closed month, or a stock entry with later stock movements stays, with the reason. A copy of the entries is saved first.
import { byId } from './catalog.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { copyEntries } from './entries-copy.mjs';
import { actionAllowed, partForUrl, actionRefusal } from '../application-access/menu-policy.mjs';

// Pulse usernames given bulk delete by the owner: Suyog Patil and Praful Gunde (both spellings of his login).
export const bulkDeleteLogins = ['suyogpatil', 'praful', 'prafulgunde'];
export const mayBulkDelete = login => bulkDeleteLogins.includes(String(login ?? '').trim().toLowerCase());
export const bulkLimit = 1000;
// Why an entry is deleted, typed by the person deleting it and kept with the deleted copy.
export function deleteReason(body) {
  const reason = String(body?.reason ?? '').replace(/\s+/g, ' ').trim();
  if (reason.length < 3) throw Error('Nothing was deleted: type the reason for deleting first.');
  return reason.slice(0, 500);
}

const nameOf = doc => (byId[doc.type]?.name ?? 'Entry') + ' ' + (doc.number ? formatIndentNumber(doc.number) : '(draft)');

// Deletes what can be deleted, newest first, and goes round again while something went: a purchase order whose GRN was
// also ticked is free once that GRN is gone. refusal: why this person may not delete this record, before the rules.
export function deleteMany(store, ids, actor, { refusal = () => '', reason } = {}) {
  let left = [...new Set(ids)].map(id => store.entry(id) ?? { id, missing: true });
  const deleted = [], kept = [];
  left = left.filter(doc => {
    const why = doc.missing ? 'This record is no longer there. It may already have been deleted.' : refusal(doc);
    if (why) kept.push({ id: doc.id, name: doc.missing ? 'Record' : nameOf(doc), why });
    return !why;
  }).sort((a, b) => String(b.created).localeCompare(String(a.created)) || String(b.number).localeCompare(String(a.number)));
  let reasons = new Map();
  for (let went = true; went && left.length;) {
    went = false; reasons = new Map();
    left = left.filter(doc => {
      try { store.remove(doc.id, { ...actor, site: doc.site }, { admin: true, reason }); deleted.push({ id: doc.id, name: nameOf(doc) }); went = true; return false; }
      catch (error) { reasons.set(doc.id, error.message); return true; }
    });
  }
  for (const doc of left) kept.push({ id: doc.id, name: nameOf(doc), why: reasons.get(doc.id) });
  return { deleted, kept };
}

// The route behind the button. mayOpen: the sites this person works in. The Delete tick of Pulse's Users & employees still holds.
export function bulkDeleteRoute({ db, store, placesOf }) {
  return (req, res) => {
    const actor = req.dieselActor, ids = req.body?.ids;
    if (!mayBulkDelete(actor.login)) return res.status(403).json({ error: 'Nothing was deleted: only Suyog Patil and Praful Gunde may delete several records together. Ask one of them, or delete your own record from its page.' });
    if (req.body?.actor !== (actor.actionContext ?? actor.id)) return res.status(403).json({ error: 'Nothing was deleted: this page was opened under another site or role. Refresh the page and try again.' });
    if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string')) return res.status(422).json({ error: 'Nothing was deleted: no record was ticked. Tick the records in the list, then press Delete selected.' });
    if (ids.length > bulkLimit) return res.status(422).json({ error: 'Nothing was deleted: ' + ids.length + ' records were ticked and at most ' + bulkLimit + ' can go at one time. Tick fewer and repeat.' });
    let reason; try { reason = deleteReason(req.body); } catch (error) { return res.status(422).json({ error: error.message }); }
    try { copyEntries(db, 'before-bulk-delete', { keep: 10 }); }
    catch (error) { return res.status(500).json({ error: 'Nothing was deleted: the backup copy could not be saved (' + (error.code ?? error.message) + '). Try again in a moment.' }); }
    const places = placesOf(actor);
    const refusal = doc => {
      const part = partForUrl('/entries/type/' + doc.type);
      if (req.dieselRights && part && !actionAllowed(req.dieselRights, part, 'Delete')) return actionRefusal(part, 'Delete');
      return places.has(doc.site) ? '' : nameOf(doc) + ' was not deleted because it is filed under ' + doc.site + ', which your login does not work in.';
    };
    const { deleted, kept } = deleteMany(store, ids, actor, { refusal, reason });
    console.log('Diesel bulk delete by ' + actor.login + ': ' + deleted.length + ' deleted, ' + kept.length + ' kept: ' + deleted.map(item => item.name).join('; '));
    res.json({ deleted: deleted.length, kept });
  };
}

export const bulkBar = `<div class="bulk-bar" data-bulk-bar hidden><strong data-bulk-count></strong><button type="button" class="bulk-delete" data-bulk-delete>Delete selected</button></div>
  <dialog class="bulk-box" data-bulk-box aria-labelledby="bulk-title"><h2 id="bulk-title" data-bulk-title></h2><p data-bulk-text></p><label class="delete-reason" data-bulk-why>Reason for deleting<textarea data-bulk-reason maxlength="500" rows="2" placeholder="Type the reason"></textarea></label><ul data-bulk-list hidden></ul>
  <div class="bulk-buttons"><button type="button" class="secondary" data-bulk-no>No, keep them</button><button type="button" class="bulk-delete" data-bulk-yes>Yes, delete</button><button type="button" class="secondary" data-bulk-done hidden>OK</button></div></dialog>
  <script type="module" src="/entries/assets/bulk-delete.js"></script>`;
