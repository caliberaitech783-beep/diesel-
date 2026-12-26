// Reads a photo or scan of a handwritten bowser stock card (one shift's diesel issue sheet) through Google Gemini,
// for the Scan & Review page of the Vehicle fuel issue. The key stays on the server, as for invoices.
import { invoiceKind } from './invoice-ai.mjs';

const endpoint = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const nullable = type => ({ type: [type, 'null'] });
const headerWords = ['location', 'date', 'shift', 'bowser', 'driver', 'supervisor'];
const headerFigures = ['pumpOpening', 'pumpClosing', 'openingHsd', 'receivedHsd', 'issuedHsd', 'balanceHsd'];
const rowWords = ['serial', 'group', 'time', 'equipment', 'operator'];
const rowFigures = ['hmr', 'kmr', 'qty'];
const unclear = { type: 'array', items: { type: 'string' } };
const schema = { type: 'object', properties: {
  header: { type: 'object', properties: { ...Object.fromEntries([...headerWords.map(key => [key, nullable('string')]), ...headerFigures.map(key => [key, nullable('number')])]), unclear } },
  rows: { type: 'array', items: { type: 'object', properties: { ...Object.fromEntries([...rowWords.map(key => [key, nullable('string')]), ...rowFigures.map(key => [key, nullable('number')])]), unclear } } },
} };
const ask = `These are photos or scans of a handwritten diesel stock card from an opencast coal mine in India: one bowser's diesel issue sheet for one shift, possibly over two pages. Read it and return JSON. Use null for anything not written; never guess a number.
header: location (mine or site name), date as YYYY-MM-DD, shift (Morning, Evening or Night), bowser (the bowser number), driver (the bowser driver), supervisor (issuing authority),
pumpOpening and pumpClosing (the pump meter readings), openingHsd, receivedHsd, issuedHsd and balanceHsd (litres of HSD as written on the card).
The decimal point is often written as a colon or a raised dot: 508:61 means 508.61 and 6932:5 means 6932.5. Keep every decimal digit of the figures, above all in qty and the pump meter readings; never round or drop them. A time stays HH:MM.
rows: one object per issue line, in the order written. serial: the serial number written for that line on the card (its S.No. column), as written. group: the section heading the line is under (for example Dumpers, Tippers, Drill Machine, Grader, Dozer, Excavator). time as HH:MM. equipment: the door or registration number exactly as written (for example V-335, E-45, T-10, MH34BZ5822). hmr and kmr: the hour and kilometre meter readings. qty: litres issued. operator: the operator or driver name.
In each unclear list, name the keys of that header or row that are hard to read (for example ["qty"] or ["pumpOpening"]).`;

const text = value => typeof value === 'string' ? value.replace(/[\x00-\x1f]/g, ' ').trim() : '';
const figure = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e10 ? Math.round(value * 1e4) / 1e4 : null;
const kept = (value, max = 80) => { const word = text(value); return word && word.length <= max && !/[<>]/.test(word) && !/^(null|n\/?a|none|-+)$/i.test(word) ? word : ''; };

// Only what reads as a sound value is kept; anything doubtful is left blank for the person to check against the card.
export function soundCard(raw, today = new Date().toISOString().slice(0, 10)) {
  const head = raw?.header ?? {}, header = {};
  for (const key of headerWords) header[key] = kept(head[key]);
  for (const key of headerFigures) header[key] = figure(head[key]);
  if (!(/^\d{4}-\d{2}-\d{2}$/.test(header.date) && Number.isFinite(Date.parse(header.date)) && header.date <= today && header.date >= '2020-01-01')) header.date = '';
  header.shift = ['Morning', 'Evening', 'Night'].find(shift => shift.toLowerCase() === header.shift.toLowerCase()) ?? '';
  const known = new Set([...headerWords, ...headerFigures]);
  header.unclear = (Array.isArray(head.unclear) ? head.unclear : []).filter(key => known.has(key));
  const rowKeys = new Set([...rowWords, ...rowFigures]);
  const rows = (Array.isArray(raw?.rows) ? raw.rows : []).slice(0, 200).map(row => {
    const line = {};
    for (const key of rowWords) line[key] = kept(row?.[key]);
    for (const key of rowFigures) line[key] = figure(row?.[key]);
    if (!/^\d{1,2}:\d{2}$/.test(line.time)) line.time = '';
    line.unclear = (Array.isArray(row?.unclear) ? row.unclear : []).filter(key => rowKeys.has(key));
    return line;
  }).filter(line => line.equipment || line.qty !== null || line.hmr !== null || line.kmr !== null);
  return { header, rows };
}

function answer(reply) {
  const seen = [];
  (function walk(value) {
    if (typeof value === 'string') { if (value.includes('{')) seen.push(value); }
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') { if (typeof value.output_text === 'string') seen.unshift(value.output_text); Object.values(value).forEach(walk); }
  })(reply);
  for (const found of seen) { try { const card = JSON.parse(found.slice(found.indexOf('{'), found.lastIndexOf('}') + 1)); if (card && typeof card === 'object' && !Array.isArray(card)) return card; } catch { /* the next text */ } }
  return null;
}

export function createStockCardAi({ key = process.env.INVOICE_READER_API_KEY, model = process.env.INVOICE_READER_MODEL || 'gemini-3.8-flash', send = globalThis.fetch, wait = 120000 } = {}) {
  const enabled = Boolean(key && String(key).trim() && typeof send === 'function');
  return {
    enabled,
    // The card read from its pages, or null when the service gives nothing usable in time.
    async read(pages) {
      if (!enabled || !pages.length) return null;
      const parts = [];
      for (const bytes of pages) {
        const kind = invoiceKind(bytes);
        if (!kind) return null;
        parts.push({ type: kind === 'application/pdf' ? 'document' : 'image', data: bytes.toString('base64'), mime_type: kind });
      }
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), wait);
      try {
        const response = await send(endpoint, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': String(key).trim() },
          body: JSON.stringify({ model, store: false, input: [...parts, { type: 'text', text: ask }], response_format: { type: 'text', mime_type: 'application/json', schema } }) });
        if (!response.ok) return null;
        const found = answer(await response.json());
        const card = found ? soundCard(found) : null;
        return card && card.rows.length ? card : null;
      } catch { return null; }
      finally { clearTimeout(timer); }
    },
  };
}
