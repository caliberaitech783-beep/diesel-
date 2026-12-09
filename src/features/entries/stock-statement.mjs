// Stock Statement: opening, stock in, stock out and closing of diesel in one storage location over a period, with the
// movements behind it. The movements come from the same stock book as the transfers and the Vehicle fuel issue:
// GRN in, Internal Transfer in and out, Inter Unit Transfer in and out, and Diesel Issue out, each valued at its GRN lots.
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { masterRows } from './live-masters.mjs';

const clean = value => String(value ?? '').trim();

// The active storage locations of the Storage Location Master.
export function statementStorages(rows = masterRows('storage-location-master')) {
  return rows.filter(row => row.Status !== 'Inactive' && clean(row['Storage Loc Code'])).map(row => {
    const code = clean(row['Storage Loc Code']), name = clean(row['Storage Loc. Name']);
    return { code, name: name && name !== code ? name : '', reg: clean(row['Bowser registration No.']),
      kind: clean(row['Storage type']) || (row['Is Tank'] === 'Yes' ? 'Tank' : 'Storage'),
      loc: clean(row.Location), site: canonicalSite(clean(row.Location)), min: Number(row['Minimum level (L)']) || 0 };
  }).sort((a, b) => a.loc.localeCompare(b.loc) || a.code.localeCompare(b.code, 'en', { numeric: true }));
}

// The figures are worked out in assets/stock-statement-figures.js, which the page uses as well.
export { stockStatement } from './assets/stock-statement-figures.js';
