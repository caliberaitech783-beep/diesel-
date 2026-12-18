import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const compact = readFileSync(new URL('./assets/compact.css', import.meta.url), 'utf8');
const navigation = readFileSync(new URL('./assets/field-navigation.js', import.meta.url), 'utf8');

test('the indent Required date shows the DD-MM-YYYY text box, never the browser mm/dd/yyyy box', () => {
  const rule = compact.split('\n').find(line => line.startsWith('.indent-card .indent-date-picker') && /opacity: 1/.test(line));
  assert.ok(rule, 'compact view shows a typed box for the Required date');
  assert.match(rule, /:not\(\[data-dmy-native\]\)/, 'the hidden browser date box stays hidden');
  assert.match(rule, /input\.dmy-text/, 'the DD-MM-YYYY box is the one shown');
});

test('the DD-MM-YYYY Required date box can be typed while Required by (days) is empty', () => {
  assert.match(navigation, /const either = \(item, field\) => \{ const own = field\.classList\?\.contains\('dmy-text'\)/);
});

test('Material In: the Delivery / Diversion Schedule hint sits under its box, never over the long label', () => {
  const css = readFileSync(new URL('./assets/material-in.css', import.meta.url), 'utf8');
  assert.match(css, /\.mi-shell label > \.ds-helper\[data-mi-summary\] \{ position:static;/);
});

test('PO: a quantity above the indent balance names the indent, the litres left and what to do', () => {
  const form = readFileSync(new URL('./assets/purchase-order-form.js', import.meta.url), 'utf8');
  assert.match(form, /el\('litres'\)\.addEventListener\('input', overIndent\)/);
  assert.match(form, /Not allowed: \$\{litres\(typed\)\} L is more than the \$\{litres\(remaining\)\} L left on indent \$\{number\}\. Enter \$\{litres\(remaining\)\} L or less, or raise a new indent for the rest\./);
});
