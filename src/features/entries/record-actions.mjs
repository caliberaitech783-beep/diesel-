// Edit / Delete at the top right of a saved record. The button opens a small window over the page with Edit and Delete;
// Delete asks once more. When the entry cannot be changed (a later entry was made from it, the month is closed, it is
// someone else's), the window says why and the two buttons stay off.
import { byId } from './catalog.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { isFuelIssue } from './fuel-issue-masters.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function recordActionTools(doc, refusal = '', editOff = Boolean(refusal)) {
  if (!doc?.id) return null;
  const name = byId[doc.type]?.name ?? doc.type, number = doc.number ? formatIndentNumber(doc.number) : 'Draft';
  // Other drafts are already open for changes on their own page; a Vehicle fuel issue opens its form with Edit.
  const openDraft = doc.status === 'Draft' && !isFuelIssue(doc);
  const off = refusal ? ' disabled' : '';
  return {
    button: '<button type="button" class="page-tool" data-record-actions-open title="Edit or delete this ' + esc(name) + '">Edit / Delete</button>',
    window: `<dialog class="ds-actions record-actions" id="record-actions" data-record="${esc(doc.id)}" aria-labelledby="record-actions-title">
      <div class="ds-actions-head"><strong id="record-actions-title">${esc(name)}</strong><button type="button" data-record-actions-close aria-label="Close">×</button></div>
      <p class="ds-actions-number">${esc(number)}</p>
      ${refusal ? `<p class="record-actions-why" data-record-actions-why>${esc(refusal)}</p>` : `<p class="record-actions-hint">${openDraft ? 'This draft can be deleted.' : 'Edit opens it again to change and save. Delete removes it completely.'}</p>`}
      <div class="ds-actions-buttons" data-record-actions-choose>${openDraft ? '' : `<button type="button" class="secondary" data-record-edit${refusal ? ' disabled' : editOff ? ' disabled title="Choose the site and role this was made in to edit it"' : ''}>Edit</button>`}<button type="button" class="danger" data-record-delete${off}>Delete</button></div>
      <div class="ds-actions-confirm" data-record-confirm hidden><p><strong>Are you sure you want to delete the document?</strong> It leaves Diesel’s lists; a copy stays with the administrators.</p>
        <label class="delete-reason">Reason for deleting<textarea data-record-reason maxlength="500" rows="2" placeholder="Type the reason"></textarea></label>
        <div class="ds-actions-buttons"><button type="button" class="secondary" data-record-delete-no>No</button><button type="button" class="danger" data-record-delete-yes>Yes</button></div></div>
      <output data-record-message role="status"></output></dialog>`,
  };
}
