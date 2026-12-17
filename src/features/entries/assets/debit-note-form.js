// Debit note form: item lines with live amounts, GST as IGST or CGST + SGST, round off and amount in words,
// the reference number picked from posted freight advices, purchase bills and GRNs, and Print.
import { debitNoteFigures, rupeesInWords } from './debit-note-figures.js';
{
  document.querySelector('[data-dn-print]')?.addEventListener('click', () => window.print());
  const form = document.querySelector('#entry-form'), root = form?.querySelector('[data-dn]');
  if (root && !root.closest('[data-locked]')) {
    let D = { refs: [] };
    try { D = JSON.parse(root.querySelector('[data-dn-data]').textContent); } catch {}
    const box = name => form.elements.namedItem(name), q = selector => root.querySelector(selector);
    const fmt = v => '₹ ' + (+v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const body = q('[data-dn-lines]'), set = (selector, text) => root.querySelectorAll(selector).forEach(node => { node.textContent = text; });
    const read = () => [...body.rows].map(row => Object.fromEntries([...row.querySelectorAll('[data-dn-cell]')].map(input => [input.dataset.dnCell, input.value.trim()])));
    function calc() {
      [...body.rows].forEach((row, index) => {
        row.querySelector('.dn-sn').textContent = String(index + 1);
        const value = name => Number(row.querySelector(`[data-dn-cell="${name}"]`).value) || 0;
        row.querySelector('.dn-amt').textContent = fmt(value('qty') * value('rate')).slice(2);
      });
      const lines = read(), rate = box('gstRate').value, figures = debitNoteFigures(lines, { gstRate: rate, transType: box('transType').value });
      box('lines').value = JSON.stringify(lines.filter(line => line.description || line.qty || line.rate));
      set('[data-dn-taxable]', fmt(figures.taxable)); set('[data-dn-rate]', String(figures.gstRate)); set('[data-dn-half]', String(figures.gstRate / 2));
      set('[data-dn-igst]', fmt(figures.igst)); set('[data-dn-cgst]', fmt(figures.cgst)); set('[data-dn-sgst]', fmt(figures.sgst));
      set('[data-dn-round]', fmt(figures.roundOff)); set('[data-dn-total]', fmt(figures.amount)); set('[data-dn-words]', rupeesInWords(figures.amount));
      root.querySelector('[data-dn-inter]').hidden = !figures.inter;
      root.querySelectorAll('[data-dn-intra]').forEach(node => { node.hidden = figures.inter; });
    }
    function addRow(focus = true) {
      const template = body.rows[0]?.cloneNode(true);
      if (!template) return;
      template.querySelectorAll('[data-dn-cell]').forEach(input => { input.value = ''; });
      body.append(template); calc();
      if (focus) template.querySelector('[data-dn-cell="description"]').focus();
    }
    // The first row is the pattern for new rows, so a note saved with no lines still has one to copy.
    if (!body.rows.length) {
      body.insertAdjacentHTML('beforeend', '<tr><td class="dn-sn">1</td>' + ['description', 'sac', 'qty', 'unit', 'rate'].map(key =>
        `<td><input data-dn-cell="${key}"${['qty', 'rate'].includes(key) ? ' type="number" min="0" class="n" step="' + (key === 'qty' ? '0.001' : '0.01') + '"' : ''}></td>`).join('') +
        '<td class="dn-amt">0.00</td><td class="dn-x"><button type="button" class="dn-remove" data-dn-remove title="Remove line">✕</button></td></tr>');
    }
    body.addEventListener('input', calc);
    body.addEventListener('click', event => {
      const button = event.target.closest('[data-dn-remove]');
      if (!button) return;
      if (body.rows.length === 1) { body.rows[0].querySelectorAll('[data-dn-cell]').forEach(input => { input.value = ''; }); }
      else button.closest('tr').remove();
      calc();
    });
    body.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target.dataset?.dnCell === 'rate' && event.target.closest('tr') === body.rows[body.rows.length - 1]) { event.preventDefault(); addRow(); }
    });
    q('[data-dn-add]').addEventListener('click', () => addRow());
    for (const name of ['gstRate', 'transType']) box(name).addEventListener('change', calc);
    // Reference no.: the numbers of the chosen module for the chosen party; picking one fills the party invoice.
    const list = root.querySelector('#dn-refs'), module = box('refModule'), ref = box('refNo'), party = box('party');
    function offer() {
      const refs = D.refs.filter(row => (!module.value || row.module === module.value) && (!party.value || row.party === party.value));
      list.replaceChildren(...refs.slice(0, 200).map(row => { const option = document.createElement('option'); option.value = row.no; option.label = row.module + ' · ' + row.party + (row.invoice ? ' · ' + row.invoice : ''); return option; }));
    }
    ref.addEventListener('change', () => {
      const found = D.refs.find(row => row.no === ref.value.trim() && (!module.value || row.module === module.value));
      if (!found) return;
      if (!module.value) module.value = found.module;
      if (!party.value && [...party.options].some(option => option.value === found.party)) party.value = found.party;
      if (found.invoice && !box('partyInvoiceNo').value) box('partyInvoiceNo').value = found.invoice;
      if (found.invoiceDate && !box('partyInvoiceDate').value) box('partyInvoiceDate').value = found.invoiceDate;
    });
    module.addEventListener('change', offer); party.addEventListener('change', offer);
    offer(); calc();
  }
}
