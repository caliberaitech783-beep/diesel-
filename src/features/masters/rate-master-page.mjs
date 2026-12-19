// The Rate Master form, laid out on the owner's Diesel Rate Master template: supplier and validity, the rate
// components with the cost break-up, and the rate register under the form. Saving goes through the normal master form.
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');

// Shown labels and help that differ from the stored field names.
const shown = {
  'Price basis (EXMI / Delivered)': { help: ' ' },
  'Effective to': { help: 'Blank = valid until next rate.' },
  'Special Additional Excise duty (₹/Ltr)': { label: 'Spl. Addl. Excise duty (₹/Ltr)' },
  'VAT (%)': { help: 'VAT rate in percent. VAT amount is rounded to 4 decimals.' },
  'VAT (₹/Ltr)': { label: 'VAT amount (₹/Ltr)' },
  'Discount type': { help: ' ' },
  'Discount amount (₹/Ltr)': { help: ' ' },
  'Freight rate (₹/Ltr)': { help: ' ' },
};
const supplierFields = ['Location', 'Supplier', 'Depot', 'Price basis (EXMI / Delivered)', 'Effective from', 'Effective to'];
const componentFields = ['Basic rate (₹/Ltr)', 'Discount (₹/Ltr) on Basic price', 'Excise duty (₹/Ltr)', 'Additional Excise duty (₹/Ltr)',
  'Special Additional Excise duty (₹/Ltr)', 'AID (₹/Ltr)', 'VAT (%)', 'VAT (₹/Ltr)', 'Landed Rate (₹/Ltr)', 'Discount type', 'Discount amount (₹/Ltr)',
  'Freight rate (₹/Ltr)', 'Gross landed cost (₹/Ltr)', 'Net landed cost (₹/Ltr)'];

export function rateMasterContent({ master, record, renderField, editable, actions, register = [], home, history, extras = '', formOpen, fileMenu = '', rateId }) {
  const field = key => master.fields.find(item => item.key === key);
  const draw = key => {
    const item = field(key);
    if (!item) return '';
    const look = shown[key] ?? {};
    // A rate saved before VAT (%) had a box was worked at 14.9%.
    const value = key === 'VAT (%)' && record && (record.values['VAT (%)'] ?? record.values['CST (%)']) === undefined && (record.values['VAT (₹/Ltr)'] ?? record.values['CST (₹/Ltr)']) !== undefined ? '14.9' : undefined;
    return renderField(item, { ...(look.label ? { label: look.label } : {}), ...(look.help !== undefined ? { hint: look.help } : {}), ...(value ? { value } : {}) });
  };
  const footer = editable ? `<div class="rm-footbar">
      <a class="rm-btn" href="${home}&amp;new=1" data-rm-cancel>✕ Cancel</a><span class="rm-sp"></span>
      <button type="button" class="rm-btn" data-rm-copy-last>↻ Copy last rate of supplier</button>
      <button type="button" class="rm-btn" data-rm-print>🖨 Print</button>
      ${actions.join(' ')}</div>` : actions.length ? `<div class="rm-footbar"><span class="rm-sp"></span>${actions.join(' ')}</div>` : '';
  return `<div class="rm" data-rate-master>
  <div class="rm-top">
    <div><h1 id="workspace-title">Rate Master</h1><div class="rm-sub">Supplier &amp; depot-wise HSD rate with tax components and landed cost</div></div>
    <div class="rm-actions-top">${editable ? `<a class="new-entry" href="${home}&amp;new=1" title="Start a blank Rate Master record">+ New entry</a>` : ''}${fileMenu}<div class="rm-idbox"><div>RATE ID</div><b>${escape(record ? rateId ?? record.code : 'Auto-generated')}</b></div></div>
  </div>
  ${record ? `<p class="record-meta">${escape(record.code)} · ${escape(record.status.replace('_', ' '))} · Revision ${record.revision}</p>` : ''}
  ${formOpen}<output class="rm-msg" aria-live="polite"></output>
  ${extras}
  <div class="rm-card">
    <div class="rm-sh">Supplier and validity</div>
    <div class="rm-body"><div class="rm-grid rm-g6">${supplierFields.map(draw).join('')}</div></div>
    <div class="rm-sh rm-sh-line">Rate components <span class="rm-r">All values in ₹ per litre</span></div>
    <div class="rm-body"><div class="rm-grid rm-g7">${componentFields.map(draw).join('')}</div>
      <div class="rm-breakup" id="rm-breakup"><span class="field-hint">Enter Basic rate to see the cost break-up.</span></div></div>
  </div>
  ${footer}</form>
  <script type="application/json" id="rm-register">${json(register)}</script>
  <div class="rm-card rm-register">
    <div class="rm-sh">Rate register <span class="rm-r" id="rm-count"></span></div>
    <div class="rm-body">
      <div class="rm-filters"><input id="rm-ftext" placeholder="Search supplier / depot / location" aria-label="Search rates"><select id="rm-fstatus" aria-label="Status"><option value="">All status</option><option>Active</option><option>Future</option><option>Expired</option></select></div>
      <div class="rm-scroll"><table><thead><tr><th>Rate ID</th><th>Location</th><th>Supplier</th><th>Depot</th><th>Basis</th><th>From</th><th>To</th>
        <th class="n">Basic</th><th class="n">Disc.</th><th class="n">Excise</th><th class="n">Addl.</th><th class="n">SAED</th><th class="n">AID</th><th class="n">VAT %</th><th class="n">VAT Amt</th>
        <th class="n">Landed</th><th class="n">Disc. Amt</th><th class="n">Freight</th><th class="n">Net Landed</th><th>Status</th><th></th></tr></thead>
        <tbody id="rm-body"></tbody></table></div>
    </div>
  </div>
  ${history}
</div>`;
}
