// The Document Reference strip at the bottom of a saved entry: the earlier documents it was made from (an indent for a
// purchase order, a purchase order for a delivery schedule, …) and the later documents made from it, at every step of
// the chain. A document refers to another when one of its boxes holds that document's id or number.
import { byId } from './catalog.mjs';
import { formatIndentNumber } from './indent-details.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const dmy = value => /^\d{4}-\d{2}-\d{2}/.test(value ?? '') ? value.slice(0, 10).split('-').reverse().join('-') : '—';
// The order the stages follow, so the strip reads from the first step to the last.
const stages = ['E1', 'E2', 'E4', 'E18', 'E7', 'E8', 'E9', 'E3', 'E21', 'E19', 'E20', 'E22', 'E11'];
const rank = type => { const at = stages.indexOf(type); return at < 0 ? stages.length : at; };

// Every text a document's boxes hold, including the boxes of its rows.
function texts(value, found = new Set(), depth = 0) {
  if (depth > 4 || value === null || value === undefined) return found;
  if (typeof value === 'string') {
    const text = value.trim();
    if (text.startsWith('[') || text.startsWith('{')) { try { return texts(JSON.parse(text), found, depth + 1); } catch { /* plain text */ } }
    if (text) found.add(text);
  } else if (Array.isArray(value)) value.forEach(item => texts(item, found, depth + 1));
  else if (typeof value === 'object') Object.values(value).forEach(item => texts(item, found, depth + 1));
  return found;
}

export function relatedDocuments(doc, all) {
  const byKey = new Map();
  for (const row of all) {
    if (row.status === 'Draft' && !row.number) continue;
    byKey.set(row.id, row);
    if (row.number) byKey.set(formatIndentNumber(row.number), row);
  }
  const refsOf = row => [...texts(row.data)].map(text => byKey.get(text)).filter(other => other && other.id !== row.id);
  const pointsTo = new Map(all.map(row => [row.id, refsOf(row)]));
  const found = new Map();
  // Earlier documents: what this one refers to, and what those refer to.
  const up = [doc];
  while (up.length) for (const other of pointsTo.get(up.shift().id) ?? refsOf(doc)) if (other.id !== doc.id && !found.has(other.id)) { found.set(other.id, other); up.push(other); }
  // Later documents: what refers to this one, and what refers to those.
  const down = [doc];
  while (down.length) {
    const from = down.shift();
    for (const row of all) if (row.id !== doc.id && !found.has(row.id) && (row.number || row.status !== 'Draft') && (pointsTo.get(row.id) ?? []).some(other => other.id === from.id)) { found.set(row.id, row); down.push(row); }
  }
  return [...found.values()].sort((a, b) => rank(a.type) - rank(b.type) || String(a.day).localeCompare(String(b.day)));
}

export function documentReferences(doc, all) {
  if (!doc?.id) return '';
  const related = relatedDocuments(doc, all);
  if (!related.length) return '';
  const row = (item, self = false) => `<tr${self ? ' class="self"' : ''}><td>${esc(byId[item.type]?.name ?? item.type)}</td>
    <td>${item.number ? `<span class="doc-ref-no">${esc(formatIndentNumber(item.number))}</span>` : '<span class="muted">Not numbered</span>'}${self ? ' <small>(this document)</small>' : ''}</td>
    <td>${dmy(item.day)}</td><td>${esc(item.status ?? '')}</td></tr>`;
  const list = [...related, doc].sort((a, b) => rank(a.type) - rank(b.type) || String(a.day).localeCompare(String(b.day)));
  return `<section class="doc-references" aria-label="Document reference"><h2>Document Reference</h2>
    <p class="doc-ref-hint">Double-click a document number to open it.</p>
    <div class="doc-ref-table"><table><thead><tr><th>Stage</th><th>Document No.</th><th>Date</th><th>Status</th></tr></thead>
    <tbody>${list.map(item => row(item, item.id === doc.id)).join('')}</tbody></table></div></section>`;
}
