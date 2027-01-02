// The Document Reference strip at the bottom of a saved entry: the earlier documents it was made from (an indent for a
// purchase order, a purchase order for a delivery / diversion schedule, …) and the later documents made from it, at every step of
// the chain. A document refers to another when one of its boxes holds that document's id or number.
import { byId } from './catalog.mjs';
import { formatIndentNumber } from './indent-details.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const dmy = value => /^\d{4}-\d{2}-\d{2}/.test(value ?? '') ? value.slice(0, 10).split('-').reverse().join('-') : '—';
// The order the stages follow, so the strip reads from the first step to the last.
const stages = ['E1', 'E2', 'E4', 'E18', 'E7', 'E8', 'E9', 'E23', 'E3', 'E21', 'E24', 'E19', 'E20', 'E22', 'E11', 'E25'];
const rank = type => { const at = stages.indexOf(type); return at < 0 ? stages.length : at; };

// Every text a document's boxes hold, including the boxes of its rows.
export function referenceTexts(value, found = new Set(), depth = 0) { return texts(value, found, depth); }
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
  // An amendment belongs to its order, so what was made from the order is shown on the amendment too.
  const amended = doc.type === 'E2' && doc.data?.amendOf ? byKey.get(doc.data.amendOf) : null;
  const down = amended ? [doc, amended] : [doc];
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
    <td>${dmy(item.day)}</td><td>${esc(item.closed ? 'Closed' : item.status ?? '')}</td></tr>`;
  const list = [...related, doc].sort((a, b) => rank(a.type) - rank(b.type) || String(a.day).localeCompare(String(b.day)));
  return `<section class="doc-references" aria-label="Document reference"><h2>Document Reference</h2>
    <p class="doc-ref-hint">Click a document number for a quick view; double-click to open it.</p>
    <div class="doc-ref-table"><table><thead><tr><th>Stage</th><th>Document No.</th><th>Date</th><th>Status</th></tr></thead>
    <tbody>${list.map(item => row(item, item.id === doc.id)).join('')}</tbody></table></div></section>`;
}

// The linked documents strip at the top of a saved entry: the same chain as the Document Reference table, one step per
// stage from the indent to the voucher, each number a link that opens it (with its own access checks). This document
// is marked; a stage with two or more documents lists each.
const short = { E1: 'Indent', E2: 'PO', E4: 'Schedule', E18: 'Material In', E7: 'GRN', E8: 'Bill', E9: 'Debit Note', E3: 'Payment',
  E21: 'Voucher', E23: 'Debit Note', E24: 'Manual Voucher', E19: 'IUT Request', E20: 'Transfer', E22: 'Stock Journal', E11: 'Fuel Issue', E25: 'Chargeable Issue' };
export function documentChain(doc, all) {
  if (!doc?.id) return '';
  const related = relatedDocuments(doc, all);
  if (!related.length) return '';
  const list = [...related, doc].sort((a, b) => rank(a.type) - rank(b.type) || String(a.day).localeCompare(String(b.day)) || String(a.number ?? '').localeCompare(String(b.number ?? '')));
  const steps = [];
  for (const item of list) {
    const last = steps.at(-1);
    if (last?.type === item.type) last.items.push(item); else steps.push({ type: item.type, items: [item] });
  }
  const link = item => {
    const number = item.number ? formatIndentNumber(item.number) : 'Not numbered';
    return item.id === doc.id ? `<b aria-current="page">${esc(number)}</b>` : `<a href="/entries/record/${esc(item.id)}">${esc(number)}</a>`;
  };
  return `<nav class="doc-chain" aria-label="Linked documents"><span class="doc-chain-title">Linked documents</span><ol>${steps.map(step =>
    `<li${step.items.some(item => item.id === doc.id) ? ' class="self"' : ''}><small>${esc(short[step.type] ?? byId[step.type]?.name ?? step.type)}</small>${step.items.map(link).join('')}</li>`).join('')}</ol></nav>`;
}
