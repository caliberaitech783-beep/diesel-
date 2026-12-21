import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const asset = name => readFileSync(new URL('./assets/' + name, import.meta.url), 'utf8');

// The comma figure is a <span> placed beside its number box, often inside a <label>. A form's "label > span" caption
// rule (GRN, purchase order, transfers, Material In) used to restyle it, so the figure sat at the top left of its box.
test('the comma figure of an amount box keeps its own layout inside any form label', () => {
  const css = asset('workspace.css');
  const rule = css.match(/span\.comma-layer\.comma-layer\.comma-layer\.comma-layer \{([^}]*)\}/)?.[1] ?? '';
  for (const part of ['display: flex', 'align-items: center', 'margin: 0', 'color: var(--ink']) assert.ok(rule.includes(part), part);
  assert.match(css, /span\.comma-layer\.comma-layer\.comma-layer\.comma-layer\[hidden\] \{ display: none; \}/);
  // Every form's caption rule is weaker than the figure's own rule, which carries four classes.
  for (const file of ['grn.css', 'purchase-order.css', 'transfer.css', 'material-in.css', 'delivery-schedule-auto.css']) {
    for (const [selector] of asset(file).matchAll(/[^{},]*label\s*>?\s*span[^{},]*(?=[,{])/g)) {
      assert.ok((selector.match(/\.|\[|:(?!:)/g) ?? []).length <= 3 && !selector.includes('#'), file + ': ' + selector.trim());
    }
  }
});

test('Freight Rate and the Invoice / Reference Amount are centred on the GRN', () => {
  assert.match(asset('grn.css'), /\.grn-sheet input\[name=freightRate\],\.grn-sheet input\[name=refAmount\]\{text-align:center\}/);
  assert.match(asset('amount-commas.js'), /style\.textAlign === 'center' \? 'center'/, 'the comma figure follows the alignment of its box');
});
