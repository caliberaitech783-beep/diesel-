// Scan & Review must not post the same stock card twice. A card is the same as one already posted when
//  1. it is the same file — the pages hash to the same fingerprint — or
//  2. it reads the same — another photo or scan of a posted card: most of its lines (vehicle and litres) are already
//     on one posted register of the site, near its date. Same date, shift and bowser make the match stronger.
import { createHash } from 'node:crypto';
import { formatIndentNumber } from './indent-details.mjs';
import { plate } from './fuel-issue-masters.mjs';

export const cardFingerprint = pages => {
  const hash = createHash('sha256');
  for (const page of pages) hash.update(createHash('sha256').update(page).digest());
  return hash.digest('hex');
};

const sheetOf = doc => { try { const sheet = JSON.parse(doc.data?.register ?? '{}'); return sheet && typeof sheet === 'object' ? sheet : {}; } catch { return {}; } };
const dayGap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;

// The posted Scan & Review registers of a site: one per card, with its lines.
export function postedCards(rows) {
  const cards = new Map();
  for (const doc of rows) {
    if (doc.type !== 'E11' || !['Posted', 'Pending posting'].includes(doc.status) || doc.data?.source !== 'Scan & Review') continue;
    const sheet = sheetOf(doc); if (!sheet.ref) continue;
    const card = cards.get(sheet.ref) ?? { ref: sheet.ref, fingerprint: sheet.cardHash ?? '', day: doc.day, shift: doc.data.shift ?? '', bowser: plate(doc.data.storage ?? sheet.bowser),
      by: doc.data.reviewedBy ?? doc.createdBy ?? '', at: doc.created ?? '', docs: [], lines: [] };
    card.docs.push(doc); card.lines.push({ vehicle: plate(doc.data.vehicle), litres: Number(doc.data.litres) || 0 });
    if (doc.created && doc.created > card.at) card.at = doc.created;
    cards.set(sheet.ref, card);
  }
  return [...cards.values()];
}

// How many lines of two cards are the same issue: the same vehicle and litres within 1 L, each line used once.
function matchedLines(a, b) {
  const left = [...b]; let matched = 0;
  for (const line of a) {
    const at = left.findIndex(other => other.vehicle && other.vehicle === line.vehicle && Math.abs(other.litres - line.litres) <= 1);
    if (at >= 0) { matched += 1; left.splice(at, 1); }
  }
  return matched;
}

const describe = (card, how, matched, total) => {
  const numbers = card.docs.map(doc => formatIndentNumber(doc.number || '')).filter(Boolean).sort();
  return { how, ref: card.ref, day: card.day, shift: card.shift, bowser: card.bowser, by: card.by, at: card.at, entries: card.docs.length,
    litres: Math.round(card.lines.reduce((sum, line) => sum + line.litres, 0) * 100) / 100, first: numbers[0] ?? '', last: numbers.at(-1) ?? '',
    firstId: card.docs.find(doc => formatIndentNumber(doc.number || '') === numbers[0])?.id ?? card.docs[0]?.id ?? '', matched, total };
};

// The posted card this one repeats, or null. `card` is { fingerprint, day, shift, bowser, lines: [{ vehicle, litres }] }.
export function sameCard(card, rows) {
  const cards = postedCards(rows);
  if (card.fingerprint) { const same = cards.find(posted => posted.fingerprint === card.fingerprint); if (same) return describe(same, 'file', same.lines.length, same.lines.length); }
  const lines = (card.lines ?? []).map(line => ({ vehicle: plate(line.vehicle), litres: Number(line.litres) || 0 })).filter(line => line.vehicle && line.litres > 0);
  if (!lines.length) return null;
  let best = null;
  for (const posted of cards) {
    if (card.day && dayGap(card.day, posted.day) > 3) continue;
    const matched = matchedLines(lines, posted.lines); if (!matched) continue;
    const share = matched / Math.max(lines.length, posted.lines.length);
    const sameSheet = card.day === posted.day && (!card.shift || card.shift === posted.shift) && (!card.bowser || plate(card.bowser) === posted.bowser);
    // Most lines repeat (70 %), or half of them on the same date, shift and bowser; a one- or two-line card must match whole.
    const enough = lines.length <= 2 ? matched === lines.length && posted.lines.length === lines.length && sameSheet : share >= 0.7 || (sameSheet && share >= 0.5 && matched >= 3);
    if (enough && (!best || share > best.share)) best = { posted, matched, share };
  }
  return best ? describe(best.posted, 'content', best.matched, Math.max(lines.length, best.posted.lines.length)) : null;
}
