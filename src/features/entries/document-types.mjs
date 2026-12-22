// The Document Type box of an entry form: only the active types the Document Type Master lists for that entry's module.
import { masterRows } from './live-masters.mjs';

// The module name in the Document Type Master for each entry that has a Document Type box.
export const documentTypeModule = { E11: 'Vehicle fuel Issue', E7: 'GRN & Department Inspection', E19: 'Inter Unit Transfer', E8: 'Purchase Bill' };
// An entry whose Document Type is fixed: a Vehicle fuel issue is always CONSUMPTION (CHARGEABLE is not offered).
export const fixedDocumentType = { E11: 'CONSUMPTION' };
const key = value => String(value ?? '').trim().toLowerCase();
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function documentTypesFor(entry, rows = masterRows('document-type-master')) {
  if (fixedDocumentType[entry]) return [fixedDocumentType[entry]];
  const module = key(documentTypeModule[entry]);
  if (!module) return [];
  return [...new Set(rows.filter(row => key(row['To be Used in (Module)']) === module && key(row.Status) !== 'inactive')
    .map(row => String(row['Document Type Name'] ?? '').trim()).filter(Boolean))];
}

// The entry's field: the choices are read when they are needed, so a type saved a moment ago is among them.
// Types an entry was saved with before the master existed stay valid on it.
export const documentTypeField = (entry, { key: name = 'documentType', optional = true, earlier = [] } = {}) =>
  ({ key: name, label: 'Document type', type: 'select', optional, get options() { return [...new Set([...documentTypesFor(entry), ...earlier])]; } });

// The options of the box: nothing chosen on a new entry, and a saved entry keeps the type it was saved with.
export function documentTypeOptions(entry, chosen = '') {
  const types = documentTypesFor(entry), current = String(chosen ?? '').trim();
  return `<option value=""${current ? '' : ' selected'}>Select type</option>` + [...new Set([...types, ...(current ? [current] : [])])]
    .map(type => `<option${type === current ? ' selected' : ''}>${esc(type)}</option>`).join('');
}
