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
