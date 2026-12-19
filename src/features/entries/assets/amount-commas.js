// Amount boxes show their figure with Indian commas inside the box (5,00,000.00) while they are not being typed in.
// The box stays a number box holding the plain figure, so forms, calculations and saving read it unchanged: the
// commas are a layer drawn over it, and typing shows the plain figure again.
const amountWords = /₹|\bamount\b|\brate\b|\bvalue\b|\bprice\b|\bfreight\b|\bbalance\b|\bcharges?\b|\bRs\b|\btds\b|\bbasic\b/i;
const amountNames = /amount|tds|basic|value|charges|rate|price|freight|balance|opening|surcharge|cess|net|total/i;
const enhanced = new WeakMap();
const grouped = raw => {
  const text = String(raw ?? '').trim();
  if (!/^-?\d+(\.\d*)?$/.test(text)) return text;
  const [whole, fraction] = text.split('.'), sign = whole.startsWith('-') ? '-' : '';
  // A whole figure reads with paise (5,00,000.00); typed decimals (a 5-decimal rate) stay as typed.
  return sign + Number(whole.replace('-', '')).toLocaleString('en-IN') + '.' + (fraction === undefined || fraction === '' ? '00' : fraction.length === 1 ? fraction + '0' : fraction);
};
function wanted(input) {
  if (input.type !== 'number' || input.hasAttribute('data-no-comma') || input.closest('[data-no-comma]')) return false;
  const label = input.closest('label')?.textContent ?? input.getAttribute('aria-label') ?? '';
  return amountNames.test(input.name || '') || amountWords.test(label) || amountWords.test(input.getAttribute('aria-label') ?? '');
}
// The layer's own look, so it sits right on every page, also where workspace.css is not loaded.
{
  const sheet = document.createElement('style'); document.head.append(sheet);
  for (const rule of ['input[type=number].comma-on { color: transparent !important; caret-color: transparent; }',
    '.comma-layer { position: absolute; display: flex; align-items: center; box-sizing: border-box; pointer-events: none; white-space: nowrap; overflow: hidden; border: 0 solid transparent; font-variant-numeric: tabular-nums; color: var(--ink, #1d2b3e); }',
    '.comma-layer[hidden] { display: none; }']) try { sheet.sheet.insertRule(rule, sheet.sheet.cssRules.length); } catch { /* an older browser */ }
}
function refresh(input) {
  const layer = enhanced.get(input);
  if (!layer) return;
  const show = input.value !== '' && document.activeElement !== input && input.offsetParent !== null;
  input.classList.toggle('comma-on', show);
  layer.hidden = !show;
  if (!show) return;
  const style = getComputedStyle(input);
  layer.textContent = grouped(input.value);
  Object.assign(layer.style, { left: input.offsetLeft + 'px', top: input.offsetTop + 'px', width: input.offsetWidth + 'px', height: input.offsetHeight + 'px',
    paddingLeft: style.paddingLeft, paddingRight: (parseFloat(style.paddingRight) || 0) + (style.textAlign === 'right' || style.textAlign === 'end' ? 0 : 0) + 'px',
    font: style.font, color: input.disabled ? style.color : '', justifyContent: style.textAlign === 'right' || style.textAlign === 'end' ? 'flex-end' : style.textAlign === 'center' ? 'center' : 'flex-start',
    borderLeftWidth: style.borderLeftWidth, borderRightWidth: style.borderRightWidth });
}
function enhance(input) {
  if (enhanced.has(input) || !wanted(input)) return;
  const parent = input.parentElement;
  if (!parent) return;
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  const layer = document.createElement('span');
  layer.className = 'comma-layer'; layer.setAttribute('aria-hidden', 'true'); layer.hidden = true;
  input.after(layer); enhanced.set(input, layer);
  for (const type of ['input', 'change', 'focus', 'blur']) input.addEventListener(type, () => refresh(input));
  new ResizeObserver(() => refresh(input)).observe(input);
  refresh(input);
}
// A value set by a script (a fetched TDS, a total) redraws the commas too.
const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
Object.defineProperty(HTMLInputElement.prototype, 'value', { configurable: true, enumerable: own.enumerable,
  get() { return own.get.call(this); },
  set(value) { own.set.call(this, value); if (enhanced.has(this)) queueMicrotask(() => refresh(this)); } });
const scan = root => { if (root.matches?.('input[type=number]')) enhance(root); root.querySelectorAll?.('input[type=number]').forEach(enhance); };
scan(document);
new MutationObserver(changes => { for (const change of changes) for (const node of change.addedNodes) if (node.nodeType === 1) scan(node); })
  .observe(document.body, { childList: true, subtree: true });
addEventListener('resize', () => document.querySelectorAll('input.comma-on').forEach(refresh));
document.addEventListener('toggle', () => document.querySelectorAll('input[type=number]').forEach(refresh), true);
