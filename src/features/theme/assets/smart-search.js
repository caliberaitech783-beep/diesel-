// Smart search, the same in every Diesel search box and on the server (window.dieselSmart / globalThis.dieselSmart):
//  · capitals, spaces, dashes, slashes and dots do not matter: v335, V-335 and V 335 are the same;
//  · any part of a word or number is found: 00016 finds CMLL/VCH/MOB/26-27/00016;
//  · every word typed must be found, in any order: "reliance majri";
//  · a small spelling slip is forgiven in longer words: relaince finds RELIANCE;
//  · a date may be typed as 15-12-2026, 15/12/2026 or 15/12 and finds the record dated 2026-12-15.
// Best matches first: a whole word or the start of a word ranks above a part of a word, and that above a spelling slip.
(root => {
  const fold = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const squash = value => fold(value).replaceAll(' ', '');
  // A typed date also reads as the stored yyyy-mm-dd, so either spelling finds it.
  const dateForms = word => {
    let m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(word);
    if (m) { const year = m[3].length === 2 ? '20' + m[3] : m[3], dd = m[1].padStart(2, '0'), mm = m[2].padStart(2, '0'); return [dd + mm + year, year + mm + dd]; }
    m = /^(\d{1,2})[-/.](\d{1,2})$/.exec(word);
    if (m) { const dd = m[1].padStart(2, '0'), mm = m[2].padStart(2, '0'); return [dd + mm, mm + dd]; }
    return null;
  };
  // Each typed word, with the spellings that count as it.
  const termsOf = query => String(query ?? '').normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean).slice(0, 8)
    .map(word => dateForms(word) ?? [squash(word)]).filter(forms => forms.some(Boolean));
  // Edits between two words (a letter added, left out, changed or two swapped), stopping once past the limit.
  const distance = (a, b, limit) => {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    let before = null, row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let value = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + cost);
        if (before && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, before[j - 2] + 1);
        next.push(value); best = Math.min(best, value);
      }
      if (best > limit) return limit + 1;
      before = row; row = next;
    }
    return row[b.length];
  };
  const slip = term => term.length >= 9 ? 2 : term.length >= 5 ? 1 : 0;
  const prepare = text => { const spaced = ' ' + fold(text) + ' '; return { spaced, joined: spaced.replaceAll(' ', ''), words: spaced.trim().split(' ') }; };
  // How well one term matches: 3 a whole word, 2 the start of a word, 1 any part, 0.5 a spelling slip, 0 not at all.
  const termScore = (hay, forms) => {
    let best = 0;
    for (const form of forms) {
      if (!form) continue;
      if (hay.spaced.includes(' ' + form + ' ')) return 3;
      if (hay.spaced.includes(' ' + form)) best = Math.max(best, 2);
      else if (hay.spaced.includes(form) || hay.joined.includes(form)) best = Math.max(best, 1);
      else if (!best && /\p{L}/u.test(form)) {
        const limit = slip(form);
        if (limit && hay.words.some(word => distance(form, word.slice(0, form.length + limit), limit) <= limit || distance(form, word, limit) <= limit)) best = 0.5;
      }
    }
    return best;
  };
  // 0 when the text does not match; otherwise higher is a better match. An empty search matches everything.
  const score = (text, query) => {
    const terms = termsOf(query);
    if (!terms.length) return 1;
    const hay = prepare(text);
    let total = 0;
    for (const forms of terms) { const one = termScore(hay, forms); if (!one) return 0; total += one; }
    return total;
  };
  const match = (text, query) => score(text, query) > 0;
  // rows sorted best match first, keeping their own order between equal matches; rows that do not match are left out.
  const rank = (rows, textOf, query) => termsOf(query).length
    ? rows.map((row, index) => ({ row, index, value: score(textOf(row), query) })).filter(item => item.value > 0)
      .sort((a, b) => b.value - a.value || a.index - b.index).map(item => item.row)
    : rows;
  root.dieselSmart = { fold, squash, score, match, rank };
})(typeof window !== 'undefined' ? window : globalThis);
