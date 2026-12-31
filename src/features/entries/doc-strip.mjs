// The document strip at the top right of every entry form: the entry's number, when it was created and by whom,
// in the same place and the same order on every form. A new entry shows that its number comes on saving, and
// "Created By" stays blank until the entry is saved.
import { formatIndentNumber } from './indent-details.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const stamp = value => value ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
  .format(new Date(value)).replace(/\//g, '-').replace(',', '').toUpperCase().split(' ') : [];

// What each form calls its number.
export const numberLabels = { E1: 'Indent No.', E2: 'P.O. No.', E3: 'Payment Advice No.', E4: 'Delivery / Diversion Schedule No.', E7: 'GRN No.', E8: 'Purchase Bill No.',
  E11: 'Entry No.', E18: 'Material In No.', E19: 'Request No.', E20: 'Transfer No.', E22: 'Journal No.', E21: 'Voucher No.', E23: 'Debit Note No.', E24: 'Voucher No.', E25: 'Issue No.' };

// kind: 'here' for the document being viewed (solid blue, "Open"), 'info' for record details, 'link' for another document it opens.
const tile = (label, value, note, pending = false, kind = '') => `<div${pending || kind ? ` class="${pending ? 'pend' : 'doc-' + kind}"` : ''}><span>${esc(label)}</span><b>${esc(value)}</b><small>${note ? esc(note) : '&nbsp;'}</small></div>`;

// extra: further numbers a form carries, e.g. the Inter Unit Transfer's challan and receive numbers, after the three.
export function docStrip(doc, { extra = [] } = {}) {
  const saved = doc.rev > 0, number = doc.number ? formatIndentNumber(doc.number) : '';
  const [day, ...time] = saved ? stamp(doc.created) : [];
  const role = doc.createdByRole ?? '';
  return `<div class="doc-strip" aria-label="Document details">`
    + tile(numberLabels[doc.type] ?? 'Entry No.', number || 'Auto-generated', number ? '' : saved ? 'On submit' : 'On save', !number, number && saved ? 'here' : '')
    + tile('Created On', day || '—', time.join(' '), !day, 'info')
    + tile('Created By', saved ? doc.createdBy || '—' : '—', saved ? role : '', !saved, 'info')
    + extra.map(([label, value, note]) => tile(label, value || 'Not yet', note, !value, value ? 'link' : '')).join('')
    + `</div>`;
}

// A form's own heading with the strip on its right.
export const withDocStrip = (heading, doc, options) => `<div class="doc-head">${heading}${docStrip(doc, options)}</div>`;
