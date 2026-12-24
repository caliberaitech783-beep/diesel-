// Close indent: an approved indent with litres left that nobody will order. Closing is permanent: the litres left are
// given up, the indent is no longer offered on a purchase order, and it can no longer be edited or deleted. Purchase
// orders already made from it carry on as they are.
import { formatIndentNumber } from './indent-details.mjs';
import { istDateTime } from '../date-format/date-format.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const litres = value => Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' litres';
const round = value => Math.round(value * 100) / 100;
export const isClosedIndent = doc => doc?.type === 'E1' && Boolean(doc.closed);

// What was approved, what purchase orders took, and what is left.
export function indentBalance(doc, rows) {
  const approved = Number(doc.result?.litres ?? 0);
  const ordered = round(rows.filter(row => row.type === 'E2' && row.data?.indent === doc.id && !row.data?.amendOf
    && !['Draft', 'Returned', 'Superseded', 'Rejected', 'Cancelled'].includes(row.status)).reduce((sum, row) => sum + Number(row.result?.litres ?? 0), 0));
  return { approved, ordered, left: Math.max(0, round(approved - ordered)) };
}

// Why this indent cannot be closed now, or nothing when it can. `may` says whether this person may close it.
export function closeRefusal(doc, rows, may) {
  const name = 'The Diesel indent ' + formatIndentNumber(doc.number || '');
  if (doc.closed) return name + ' is already closed' + closedDetail(doc, ' ') + '.';
  if (doc.status !== 'Posted') return name + ' was not closed because it is not approved yet. Only an approved indent is closed; one that is not needed can be deleted.';
  if (!may) return name + ' was not closed because only the person who made it, an indent approver or a Diesel administrator can close it. Ask ' + (doc.createdBy || 'the person who made it') + ' or an indent approver.';
  const waiting = rows.find(row => row.type === 'E2' && row.data?.indent === doc.id && row.status === 'Awaiting approval');
  if (waiting) return name + ' was not closed because the Purchase order ' + formatIndentNumber(waiting.number || '') + ' made from it is waiting for approval. Approve or decline that order first, then close the indent.';
  return '';
}

export const closedDetail = (doc, lead = '') => doc.closed ? lead + 'by ' + doc.closed.by + ' · ' + istDateTime(doc.closed.at) + ' IST' : '';
export const closedText = doc => closedDetail(doc) + ' · ' + litres(doc.closed.ordered) + ' ordered of ' + litres(doc.closed.approved) + ' · ' + litres(doc.closed.left) + ' given up'
  + (doc.closed.reason ? ' · ' + doc.closed.reason : '');

export function indentCloseTools(doc, rows, may) {
  if (doc?.type !== 'E1' || doc.status !== 'Posted' || doc.closed || doc.editing || !may) return null;
  const refusal = closeRefusal(doc, rows, may), { approved, ordered, left } = indentBalance(doc, rows);
  return {
    button: '<button type="button" class="page-tool" data-indent-close-open title="Close this indent permanently, so no more purchase orders are made from it">Close indent</button>',
    window: `<dialog class="ds-actions record-actions" id="indent-close" data-record="${esc(doc.id)}" aria-labelledby="indent-close-title">
      <div class="ds-actions-head"><strong id="indent-close-title">Close indent</strong><button type="button" data-indent-close-cancel aria-label="Cancel">×</button></div>
      <p class="ds-actions-number">${esc(formatIndentNumber(doc.number))}</p>
      ${refusal ? `<p class="record-actions-why">${esc(refusal)}</p>` : `<dl class="indent-close-figures"><dt>Approved</dt><dd>${litres(approved)}</dd><dt>Ordered</dt><dd>${litres(ordered)}</dd><dt>Left</dt><dd>${litres(left)}</dd></dl>
      <p class="record-actions-hint"><strong>This cannot be undone.</strong> The ${litres(left)} left will not be ordered, and this indent will no longer be shown when making a Purchase Order.</p>
      <label class="indent-close-reason">Reason (optional)<input type="text" maxlength="300" data-indent-close-reason autocomplete="off"></label>
      <div class="ds-actions-buttons"><button type="button" class="secondary" data-indent-close-cancel>Cancel</button><button type="button" class="danger" data-indent-close-yes>Close permanently</button></div>`}
      <output data-indent-close-message role="status"></output></dialog>`,
  };
}
