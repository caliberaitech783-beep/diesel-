import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dmy, istDate, istDateTime } from './date-format.mjs';
import { themeHead } from '../theme/theme-toggle.mjs';

test('dates read DD-MM-YYYY, with India time when a time is shown', () => {
  assert.equal(dmy('2026-12-15'), '15-12-2026');
  assert.equal(dmy('2026-12-15T04:00:00Z'), '15-12-2026');
  assert.equal(dmy('Not a date'), 'Not a date');
  assert.equal(istDate('2026-12-14T20:00:00Z'), '15-12-2026', 'late evening UTC is the next day in India');
  assert.equal(istDateTime('2026-11-27T11:10:00.000Z'), '27-11-2026 04:40 PM');
  assert.equal(istDateTime(''), '');
});

test('every page loads the script that shows date boxes as DD-MM-YYYY', async () => {
  assert.match(themeHead, /<script defer src="\/theme\/assets\/dates\.js"><\/script>/);
  const script = await readFile(new URL('../theme/assets/dates.js', import.meta.url), 'utf8');
  assert.match(script, /dd-mm-yyyy/);
});

test('History is moved to the bottom of every page that shows it', async () => {
  const shell = await readFile(new URL('../entries/assets/workspace-shell.js', import.meta.url), 'utf8');
  assert.match(shell, /querySelectorAll\('\.record-history, \.page-history'\)[\s\S]*main\.append\(history\)/);
  const page = await readFile(new URL('../entries/entry-page.mjs', import.meta.url), 'utf8');
  assert.equal(page.match(/istDateTime\(h\.stamp\)/g)?.length, 2, 'History times read DD-MM-YYYY');
});

test('smart search: punctuation, word order, a spelling slip and the way a date is typed do not matter', async () => {
  await import('../theme/assets/smart-search.js');
  const { match, rank } = globalThis.dieselSmart;
  const voucher = 'CMLL/VCH/MOB/26-27/00016 Majri OC RELIANCE INDUSTRIES LTD(BG) 2026-12-15';
  for (const query of ['00016', 'reliance majri', 'majri reliance', 'relaince', '15-12-2026', '15/12', 'vch mob 00016', 'V-335'.replace('V-335', 'cmll vch')]) assert.ok(match(voucher, query), query);
  for (const query of ['sasti', 'reliance sasti', '16-12-2026']) assert.ok(!match(voucher, query), query);
  assert.ok(match('V335 - 2330926', 'v-335') && match('V335 - 2330926', 'V 335'));
  assert.deepEqual(rank(['TAXACCOUNT', 'COST CENTRE', 'ACCOUNT HEAD'], text => text, 'acc'), ['ACCOUNT HEAD', 'TAXACCOUNT'], 'the start of a word first; no match left out');
  assert.match(themeHead, /smart-search\.js/);
  assert.match(themeHead, /site-ticks\.js/);
});

test('a register search may carry filters: site:, status:, >figure and <figure, with the rest searched smartly', async () => {
  const { searchFilters } = await import('../entries/entry-register.mjs');
  assert.deepEqual(searchFilters('reliance site:majri status:approved >30,000'), { rest: 'reliance', site: 'majri', status: 'approved', above: 30000, below: null });
  assert.deepEqual(searchFilters('<5000 tanker'), { rest: 'tanker', site: '', status: '', above: null, below: 5000 });
  assert.equal(searchFilters('CMLL/IND/MOB/26-27/00014').rest, 'CMLL/IND/MOB/26-27/00014');
  assert.match(themeHead, /register-search\.js/);
});
