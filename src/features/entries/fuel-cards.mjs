// Posted stock cards of the Diesel Issue Register: every Vehicle fuel issue posted from one card shares the card's
// register (sheet details and a ref). They are gathered here into cards to list, view, export as a PDF, and searched
// by vehicle.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { esc } from './entry-shell.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { letterheadPainter } from './letterhead.mjs';

const plate = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const dmy = value => /^\d{4}-\d{2}-\d{2}/.test(value ?? '') ? String(value).slice(0, 10).split('-').reverse().join('-') : '';
const fmt = (value, digits = 0) => value === undefined || value === null || value === '' || !Number.isFinite(Number(value)) ? '—'
  : Number(value).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const when = stamp => stamp ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
  .format(new Date(stamp)).replace(/\//g, '-').replace(',', '').toUpperCase() : '';
const sheetOf = doc => { try { return JSON.parse(doc.data?.register || '{}'); } catch { return {}; } };
const run = r => [r.runKm !== undefined ? fmt(r.runKm, 1) + ' km' : '', r.runHr !== undefined ? fmt(r.runHr, 1) + ' hr' : ''].filter(Boolean).join(' · ');
const average = r => [r.kmPerLitre !== undefined ? fmt(r.kmPerLitre, 2) + ' km/L' : '', r.litresPerHour !== undefined ? fmt(r.litresPerHour, 2) + ' L/hr' : ''].filter(Boolean).join(' · ');
const SHEET_CHECKS = ['Opening + Received = Balance + Issued', 'Pump meter (Closing − Opening) = Issued', 'Total of entries = Issued', 'Entries total = Pump meter'];

// Every posted card, newest first.
// A card a supervisor scanned is not among them until it is posted; `waiting` finds it as well.
export function postedCards(rows, { waiting = false } = {}) {
  const cards = new Map();
  for (const doc of rows ?? []) {
    if (doc.type !== 'E11' || !doc.data?.register || ['Draft', 'Superseded', 'Rejected', ...(waiting ? [] : ['Pending posting'])].includes(doc.status)) continue;
    const sheet = sheetOf(doc), ref = sheet.ref;
    if (!ref) continue;
    const card = cards.get(ref) ?? { ref, sheet, day: doc.day, shift: doc.data.shift, location: doc.data.location, bowser: sheet.bowser || doc.data.storage,
      reviewedBy: doc.data.reviewedBy, createdBy: doc.createdBy ?? doc.maker, at: doc.created, entries: [] };
    card.entries.push(doc);
    if (doc.created > card.at) card.at = doc.created;
    cards.set(ref, card);
  }
  for (const card of cards.values()) {
    card.entries.sort((a, b) => String(a.number).localeCompare(String(b.number), 'en', { numeric: true }));
    card.litres = card.entries.reduce((sum, doc) => sum + (Number(doc.data.litres) || 0), 0);
    card.first = formatIndentNumber(card.entries[0].number); card.last = formatIndentNumber(card.entries.at(-1).number);
    card.flagged = card.entries.filter(doc => doc.data.flags || doc.data.override).length;
  }
  return [...cards.values()].sort((a, b) => String(b.day).localeCompare(String(a.day)) || String(b.at).localeCompare(String(a.at)));
}

// Every fuel issue of a vehicle (door number or registration, any spelling), newest first.
export function vehicleIssues(rows, query) {
  const key = plate(query);
  if (!key) return [];
  return (rows ?? []).filter(doc => doc.type === 'E11' && doc.status === 'Posted' && plate(doc.data?.vehicle).includes(key))
    .sort((a, b) => String(b.day).localeCompare(String(a.day)) || String(b.created).localeCompare(String(a.created)));
}

const sheetRows = card => {
  const s = card.sheet;
  return [['Location', card.location], ['Date', dmy(card.day)], ['Shift', card.shift], ['Bowser', card.bowser], ['Bowser driver', s.bowserDriver], ['Supervisor', s.supervisor],
    ['Pump meter opening', fmt(s.pumpOpening, 2)], ['Pump meter closing', fmt(s.pumpClosing, 2)], ['Opening HSD (L)', fmt(s.openingHsd, 2)], ['Received HSD (L)', fmt(s.receivedHsd, 2)],
    ['Issued HSD (L) as written', fmt(s.issuedHsd, 2)], ['Balance HSD (L) as written', fmt(s.balanceHsd, 2)]];
};
const accepted = card => Object.entries(card.sheet.accepted ?? {}).map(([key, reason]) => [SHEET_CHECKS[Number(String(key).replace(/\D/g, ''))] ?? key, reason]);

// The page of one posted card: sheet details, what was wrong and how it was settled, every entry, and the scan.
export function cardView(card, scans = []) {
  const s = card.sheet, notes = accepted(card);
  const rows = card.entries.map((doc, i) => {
    const d = doc.data, r = doc.result ?? {}, flag = [d.flags, d.override ? 'Accepted: ' + d.override : ''].filter(Boolean).join(' · ');
    return `<tr class="${flag ? 'flagged' : ''}"><td class="c">${i + 1}</td><td class="c">${esc(d.cardSerial ?? '')}</td><td>${esc(d.time ?? '')}</td><td><b>${esc(d.vehicle)}</b></td>
      <td class="n">${fmt(d.hmr, 1)}</td><td class="n">${fmt(d.kmr, 1)}</td><td class="n">${fmt(d.litres, 0)}</td><td>${esc(d.driver ?? '')}</td><td class="n">${esc(run(r) || '—')}</td><td class="n">${esc(average(r) || '—')}</td>
      <td>${flag ? `<span class="fc-flag">${esc(flag)}</span>` : '<span class="fc-ok">OK</span>'}</td><td><a href="/entries/record/${esc(doc.id)}">${esc(formatIndentNumber(doc.number))}</a></td></tr>`;
  }).join('');
  const scanHtml = scans.length ? scans.map((scan, i) => /pdf/i.test(scan.mime)
    ? `<iframe src="/entries/fuel-issue/card/${esc(card.ref)}/scan/${i}" title="Scanned card page ${i + 1}"></iframe>`
    : `<a href="/entries/fuel-issue/card/${esc(card.ref)}/scan/${i}" target="_blank" rel="noopener"><img src="/entries/fuel-issue/card/${esc(card.ref)}/scan/${i}" alt="Scanned card page ${i + 1}"></a>`).join('')
    : '<p class="fc-none">The scan was not kept for this card (cards posted before 18-12-2026 have no scan).</p>';
  return `<div class="fuel-card">
  <div class="fc-head"><div><p class="fc-eyebrow">Diesel Issue Register · posted card</p><h1>${esc(card.location)} · ${esc(dmy(card.day))} · ${esc(card.shift)} shift</h1>
    <p class="fc-sub">Bowser ${esc(card.bowser)} · ${card.entries.length} entries · ${fmt(card.litres, 0)} L · ${esc(card.first === card.last ? card.first : card.first + ' – ' + card.last)}</p></div>
    <div class="fc-actions"><a class="fc-btn" href="/entries/fuel-issue/cards">← All cards</a><a class="fc-btn primary" href="/entries/fuel-issue/card/${esc(card.ref)}.pdf">⬇ Export PDF</a></div></div>
  <div class="fc-layout"><div>
  <section class="fc-panel"><h2>Sheet details</h2><dl class="fc-sheet">${sheetRows(card).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v || '—')}</dd></div>`).join('')}</dl>
    ${notes.length ? `<h3>Sheet checks accepted</h3><ul class="fc-notes">${notes.map(([check, reason]) => `<li><b>${esc(check)}</b> · ${esc(reason)}</li>`).join('')}</ul>` : '<p class="fc-okline">✓ All four sheet checks matched.</p>'}
    <p class="fc-by">Reviewed by <b>${esc(card.reviewedBy || '—')}</b> · posted by ${esc(card.createdBy || '—')} on ${esc(when(card.at))}${card.flagged ? ` · <b>${card.flagged}</b> entr${card.flagged === 1 ? 'y' : 'ies'} flagged on review` : ''}</p></section>
  <section class="fc-panel"><h2>Issue entries</h2><div class="fc-table"><table><thead><tr><th>S.No.</th><th>Card S.No.</th><th>Time</th><th>Vehicle</th><th class="n">HMR</th><th class="n">KMR</th><th class="n">Qty (L)</th><th>Operator / Driver</th><th class="n">Run</th><th class="n">Average</th><th>On review</th><th>Entry No.</th></tr></thead>
    <tbody>${rows}</tbody><tfoot><tr><td colspan="6">Total issued</td><td class="n">${fmt(card.litres, 0)}</td><td colspan="5"></td></tr></tfoot></table></div></section>
  </div><aside class="fc-panel fc-scan"><h2>Scanned card</h2>${scanHtml}</aside></div></div>`;
}

// The list of posted cards and the vehicle search.
export function cardsList(cards, { q = '', issues = [] } = {}) {
  const search = `<form class="fc-search" method="get"><input type="search" name="q" value="${esc(q)}" placeholder="Search a vehicle, e.g. V333" aria-label="Search a vehicle"><button>Search</button>${q ? '<a href="/entries/fuel-issue/cards">Clear</a>' : ''}</form>`;
  const history = q ? (() => {
    const total = issues.reduce((sum, doc) => sum + (Number(doc.data.litres) || 0), 0);
    return `<section class="fc-panel"><h2>${esc(q.toUpperCase())} · ${issues.length} fuel issue${issues.length === 1 ? '' : 's'} · ${fmt(total, 0)} L</h2>${issues.length ? `<div class="fc-table"><table><thead><tr><th>Date</th><th>Shift</th><th>Vehicle</th><th class="n">HMR</th><th class="n">KMR</th><th class="n">Qty (L)</th><th class="n">Run</th><th class="n">Average</th><th>Operator / Driver</th><th>Bowser</th><th>Card</th><th>Entry No.</th></tr></thead><tbody>${issues.map(doc => {
      const d = doc.data, r = doc.result ?? {}, ref = sheetOf(doc).ref;
      return `<tr><td>${esc(dmy(doc.day))}</td><td>${esc(d.shift ?? '')}</td><td><b>${esc(d.vehicle)}</b></td><td class="n">${fmt(d.hmr, 1)}</td><td class="n">${fmt(d.kmr, 1)}</td><td class="n">${fmt(d.litres, 0)}</td><td class="n">${esc(run(r) || '—')}</td><td class="n">${esc(average(r) || '—')}</td><td>${esc(d.driver ?? '')}</td><td>${esc(d.storage ?? '')}</td>
        <td>${ref ? `<a href="/entries/fuel-issue/card/${esc(ref)}">View card</a>` : esc(d.source ?? '')}</td><td><a href="/entries/record/${esc(doc.id)}">${esc(formatIndentNumber(doc.number))}</a></td></tr>`;
    }).join('')}</tbody></table></div>` : '<p class="fc-none">No posted fuel issue for this vehicle.</p>'}</section>`;
  })() : '';
  const list = cards.length ? `<div class="fc-table"><table><thead><tr><th>Date</th><th>Shift</th><th>Location</th><th>Bowser</th><th class="n">Entries</th><th class="n">Litres</th><th class="n">Flagged</th><th>Reviewed by</th><th>Entry Nos.</th><th></th></tr></thead><tbody>${cards.map(card =>
    `<tr><td>${esc(dmy(card.day))}</td><td>${esc(card.shift)}</td><td>${esc(card.location)}</td><td>${esc(card.bowser)}</td><td class="n">${card.entries.length}</td><td class="n">${fmt(card.litres, 0)}</td><td class="n">${card.flagged || '—'}</td>
      <td>${esc(card.reviewedBy || '')}</td><td>${esc(card.first === card.last ? card.first : card.first + ' – ' + card.last)}</td><td class="fc-row-actions"><a href="/entries/fuel-issue/card/${esc(card.ref)}">View</a><a href="/entries/fuel-issue/card/${esc(card.ref)}.pdf">PDF</a></td></tr>`).join('')}</tbody></table></div>`
    : '<p class="fc-none">No stock card has been posted yet.</p>';
  return `<div class="fuel-card"><div class="fc-head"><div><p class="fc-eyebrow">Diesel Issue Register</p><h1>Posted stock cards</h1><p class="fc-sub">View any posted card with its scan and review, export it as a PDF, or search a vehicle's fuel history.</p></div>
    <div class="fc-actions"><a class="fc-btn" href="/entries/new/E11">+ New card</a></div></div>${search}${history}<section class="fc-panel"><h2>Cards</h2>${list}</section></div>`;
}

// A posted card as a PDF on A4 landscape: letterhead, sheet details and checks, every entry, and the scan pages after.
// The downloaded card carries no entry numbers.
export async function cardPdf(card, scans = []) {
  const pdf = await PDFDocument.create(), regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.08, 0.1, 0.14), line = rgb(0.6, 0.64, 0.7), red = rgb(0.64, 0.17, 0.17), W = 841.89, H = 595.28, left = 30, right = W - 30;
  const latin = value => String(value ?? '').replace(/[–—]/g, '-').replace(/[−]/g, '-').replace(/[·]/g, '-').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
  const letterhead = await letterheadPainter(pdf, { regular, bold, ink, line, left, right });
  let page, y;
  const fresh = () => { page = pdf.addPage([W, H]); y = letterhead(page, H - 24) - 8; };
  const text = (value, x, yy, size = 8, font = regular, color = ink) => page.drawText(latin(value), { x, y: yy, size, font, color });
  const fit = (value, width, size = 8, font = regular) => { let v = latin(value); while (v && font.widthOfTextAtSize(v, size) > width) v = v.slice(0, -1); return v; };
  fresh();
  text('DIESEL ISSUE REGISTER - STOCK CARD', left, y, 12, bold); y -= 16;
  text(`${card.location} - ${dmy(card.day)} - ${card.shift} shift - Bowser ${card.bowser} - ${card.entries.length} entries - ${fmt(card.litres, 0)} L`, left, y, 9); y -= 16;
  const pairs = sheetRows(card), colW = (right - left) / 4;
  pairs.forEach(([k, v], i) => { const x = left + (i % 4) * colW, yy = y - Math.floor(i / 4) * 22; text(k, x, yy, 7, regular, line); text(v || '-', x, yy - 10, 9, bold); });
  y -= Math.ceil(pairs.length / 4) * 22 + 6;
  const notes = accepted(card);
  text(notes.length ? 'Sheet checks accepted: ' + notes.map(([c, r]) => c + ' (' + r + ')').join('; ') : 'All four sheet checks matched.', left, y, 8, regular, notes.length ? red : ink); y -= 12;
  text(`Reviewed by ${card.reviewedBy || '-'} - posted by ${card.createdBy || '-'} on ${when(card.at)}`, left, y, 8); y -= 16;
  const cols = [['S.No.', 30], ['Card S.No.', 44], ['Time', 36], ['Vehicle', 80], ['HMR', 56, 1], ['KMR', 62, 1], ['Qty (L)', 44, 1], ['Operator / Driver', 92], ['Run', 58, 1], ['Average', 70, 1], ['On review', 0]];
  const last = right - left - cols.slice(0, -1).reduce((s, c) => s + c[1], 0); cols[cols.length - 1][1] = last;
  const header = () => { let x = left; page.drawRectangle({ x: left, y: y - 4, width: right - left, height: 15, color: rgb(0.93, 0.95, 0.97) });
    for (const [label, w, num] of cols) { const v = latin(label); text(v, num ? x + w - 4 - bold.widthOfTextAtSize(v, 7.5) : x + 3, y, 7.5, bold); x += w; } y -= 16; };
  header();
  card.entries.forEach((doc, i) => {
    if (y < 40) { fresh(); header(); }
    const d = doc.data, r = doc.result ?? {}, flag = [d.flags, d.override ? 'Accepted: ' + d.override : ''].filter(Boolean).join(' - ');
    const values = [i + 1, d.cardSerial ?? '', d.time ?? '', d.vehicle, fmt(d.hmr, 1), fmt(d.kmr, 1), fmt(d.litres, 0), d.driver ?? '', run(r) || '-', average(r) || '-', flag || 'OK'];
    let x = left;
    cols.forEach(([, w, num], c) => { const v = fit(values[c], w - 6, 7.5); text(v, num ? x + w - 4 - regular.widthOfTextAtSize(v, 7.5) : x + 3, y, 7.5, regular, c === 10 && flag ? red : ink); x += w; });
    page.drawLine({ start: { x: left, y: y - 4 }, end: { x: right, y: y - 4 }, thickness: 0.4, color: line });
    y -= 13;
  });
  text('Total issued: ' + fmt(card.litres, 0) + ' L', left, y - 4, 9, bold);
  for (const scan of scans) {
    try {
      const image = /png/i.test(scan.mime) ? await pdf.embedPng(scan.bytes) : /jpe?g/i.test(scan.mime) ? await pdf.embedJpg(scan.bytes) : null;
      if (image) { const p = pdf.addPage([H, W]), scale = Math.min((H - 40) / image.width, (W - 40) / image.height); p.drawImage(image, { x: (H - image.width * scale) / 2, y: (W - image.height * scale) / 2, width: image.width * scale, height: image.height * scale }); }
      else if (/pdf/i.test(scan.mime)) { const source = await PDFDocument.load(scan.bytes); for (const copied of await pdf.copyPages(source, source.getPageIndices())) pdf.addPage(copied); }
    } catch { /* a page that cannot be added is left out */ }
  }
  return Buffer.from(await pdf.save());
}
