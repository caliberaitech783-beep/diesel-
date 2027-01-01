// The filter boxes of every report: several choices can be ticked in one box. Nothing ticked means all of them.
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

// The ticked choices of one box, from its address: ?site=A&site=B, or the single value of an older link.
export const picks = value => [...new Set([value ?? []].flat().filter(item => typeof item === 'string').map(item => item.trim().slice(0, 200)).filter(Boolean))].slice(0, 2000);
// Sent by the site box when every site is ticked, so the bowser box that waits for it stays open.
export const everything = 'All';
export const picked = (chosen, value) => { const list = picks(chosen); return !list.length || list.includes(everything) || [value ?? ''].flat().some(own => list.includes(String(own))); };
// "Sasti OC, Majri OC", or "7 chosen" when the names would not fit.
export const pickWords = chosen => { const list = picks(chosen); return list.length > 4 ? list.length + ' chosen' : list.join(', '); };
// Which sites each choice of a box belongs to, so the box lists only what belongs to the ticked sites (owner, 01-01-2027).
// by: the name of the site box; key, site: the row's own keys; more: [choice, site] pairs of a master without entries.
export function narrowBy(by, rows, key, site, more = []) {
  const at = new Map(), put = (value, where) => { if (!value || !where) return; if (!at.has(value)) at.set(value, new Set()); at.get(value).add(String(where)); };
  for (const row of rows) for (const where of [row[site]].flat()) put(String(row[key] ?? ''), where);
  for (const [value, where] of more) put(value, where);
  return { by, at };
}
// narrow.waits: what the box says while it stays closed because no site is ticked yet (owner, 01-01-2027).
// values: names, or [value, label] pairs. assets/smart-pick.js turns it into a search box with ticks and Select all.
// all: what is sent when every choice is ticked; without it, ticking everything is the same as ticking nothing.
export function multiSelect(name, values, chosen, { placeholder = 'All · type to search', all = '', required = false, id = '', narrow } = {}) {
  const list = picks(chosen), pairs = values.map(value => Array.isArray(value) ? value : [value, value]);
  for (const value of list) if (value !== all && !pairs.some(([own]) => own === value)) pairs.push([value, value]);
  return `<select${id ? ` id="${esc(id)}"` : ''}${name ? ` name="${esc(name)}"` : ''} multiple size="1" data-smart-multi data-smart-placeholder="${esc(placeholder)}"${all ? ` data-all="${esc(all)}"` : ''}${required ? ' data-required="true"' : ''}${narrow ? ` data-narrow-by="${esc(narrow.by)}"${narrow.waits ? ` data-waits="${esc(narrow.waits)}"` : ''}` : ''}>${pairs.map(([value, label]) => `<option value="${esc(value)}"${list.includes(value) || (all && list.includes(all)) ? ' selected' : ''}${narrow ? ` data-at="${esc([...(narrow.at.get(value) ?? [])].join('|'))}"` : ''}>${esc(label)}</option>`).join('')}</select>`;
}
