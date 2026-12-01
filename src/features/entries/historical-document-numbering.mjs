import { byId } from './catalog.mjs';
import { documentLocationCode, documentNumberLabel } from './document-numbering.mjs';
import { indentFinancialYear } from './indent-details.mjs';
import { validDate } from './entry-rules.mjs';

const canonicalNumber = /^CMLL\/[A-Z0-9]{2,4}\/[A-Z0-9]{2,4}\/\d{2}-\d{2}\/\d{5}$/;
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

function labelFor(doc) {
  if (!byId[doc.type] || typeof doc.site !== 'string' || !doc.site || !dayPattern.test(doc.day ?? '') || !validDate(doc.day)) return null;
  try { return documentNumberLabel(doc.type, doc.site, indentFinancialYear(doc.day)); }
  catch { return null; }
}

const order = (first, second) => first.day.localeCompare(second.day)
  || String(first.created ?? '').localeCompare(String(second.created ?? '')) || first.id.localeCompare(second.id);

// Reassign historic numbers once, keeping each former number with the record and
// appending an audit event. IDs and the existing approval snapshots stay intact.
export function migrateHistoricalDocumentNumbers(db, now = new Date()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const rows = db.prepare('SELECT id,document FROM entry_review_docs ORDER BY id').all()
      .map(row => ({ id: row.id, doc: JSON.parse(row.document) }))
      .filter(row => row.doc.number && labelFor(row.doc))
      .map(row => ({ ...row, label: labelFor(row.doc) }));
    if (!rows.length) { db.exec('COMMIT'); return 0; }

    const groups = new Map();
    for (const row of rows) {
      if (!groups.has(row.label)) groups.set(row.label, []);
      groups.get(row.label).push(row);
    }

    const changes = [];
    const occupiedByLabel = new Map();
    for (const [label, group] of groups) {
      const ordered = [...group].sort((a, b) => order(a.doc, b.doc));
      const occupied = new Set();
      const keep = new Set();
      for (const row of ordered) {
        const current = String(row.doc.number);
        const match = canonicalNumber.exec(current);
        if (match && current.startsWith(label + '/') && !occupied.has(Number(match[0].split('/').at(-1)))) {
          occupied.add(Number(match[0].split('/').at(-1)));
          keep.add(row.doc.id);
        }
      }
      for (const row of ordered) {
        if (keep.has(row.doc.id)) continue;
        let serial = 1;
        while (occupied.has(serial)) serial++;
        if (serial > 99999) throw new Error('Historical numbering exceeds the five-digit serial range for ' + label + '.');
        occupied.add(serial);
        changes.push({ ...row, nextNumber: label + '/' + String(serial).padStart(5, '0') });
      }
      occupiedByLabel.set(label, occupied);
    }
    if (!changes.length) { db.exec('COMMIT'); return 0; }

    const stamp = now.toISOString();
    const update = db.prepare('UPDATE entry_review_docs SET document=? WHERE id=?');
    const audit = db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot) VALUES(?,?,?,?,?)');
    const counter = db.prepare('INSERT INTO entry_review_numbers(site,type,year,n) VALUES(?,?,?,?) ON CONFLICT(site,type,year) DO UPDATE SET n=MAX(n,excluded.n)');
    for (const change of changes) {
      const doc = { ...change.doc };
      const old = String(doc.number);
      doc.legacyNumbers = [...new Set([...(Array.isArray(doc.legacyNumbers) ? doc.legacyNumbers : []), old])];
      doc.number = change.nextNumber;
      doc.rev = Number.isInteger(doc.rev) ? doc.rev + 1 : 1;
      doc.updated = stamp;
      const snapshot = JSON.stringify(doc);
      update.run(snapshot, doc.id);
      audit.run(doc.id, 'Diesel numbering migration', 'Document number updated · former number ' + old, stamp, snapshot);
    }
    for (const change of changes) {
      const doc = change.doc, location = documentLocationCode(doc.site), year = indentFinancialYear(doc.day);
      const max = Math.max(...occupiedByLabel.get(change.label));
      counter.run(location, doc.type, year, max);
    }
    db.exec('COMMIT');
    return changes.length;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
