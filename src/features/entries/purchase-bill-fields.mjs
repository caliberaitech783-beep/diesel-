// Supplier bill match (E8) on the owner's Purchase Bill & Pass template. The page draws the form;
// assets/purchase-bill.js fills it, works out the amounts and saves through the entry store.
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const req = '<span class="req">*</span>';

export function purchaseBillHeading() {
  return `<div class="pb pb-top"><header class="page-head">
  <div class="title-wrap"><div class="mark">PB</div><div><div class="eyebrow">Purchase · Bill Entry &amp; Pass</div><h1>Purchase Bill <span class="status" id="stat">Draft</span></h1></div></div>
  <div class="docs" id="docs"></div></header></div>`;
}

export function purchaseBillPage(actor, page) {
  return `<div class="pb" id="pb" data-actor="${esc(actor.actionContext ?? actor.id)}">
<script type="application/json" id="pb-data">${json(page)}</script>
<section class="panel">
  <div class="panel-head"><h2><i>1</i>Bill Details</h2><button class="btn-sm" id="editBill" type="button" hidden>Edit Bill</button></div>
  <div class="panel-body">
    <div class="fgrid">
      <div class="field"><label for="b_loc">Location${req}</label><select id="b_loc" class="bl"></select><span class="help"></span></div>
      <div class="field"><label for="b_rec">Rec Date${req}</label><input type="date" id="b_rec" class="bl" min="${esc(page.earliest)}" max="${esc(page.today)}"><span class="help"></span></div>
      <div class="field"><label for="b_party">Party Name${req}</label><input id="b_party" class="bl" list="partyList" placeholder="Type or pick party" autocomplete="off" maxlength="200"><span class="help" id="b_partyH">&nbsp;</span></div>
      <div class="field cb"><label for="b_bill">Bill No.${req}</label><input id="b_bill" class="bl" placeholder="Pick pending GRN bill" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="b_billL"><div class="cbl" id="b_billL" hidden></div><span class="help" id="b_billH">&nbsp;</span></div>

      <div class="field"><label>P.O. No.</label><div class="ro" id="b_po">—</div><span class="help"></span></div>
      <div class="field"><label>Bill Date</label><div class="ro" id="b_bdate">—</div><span class="help"></span></div>
      <div class="field"><label>Party GSTIN</label><div class="ro" id="b_pgst">—</div><span class="help"></span></div>
      <div class="field"><label>Party PAN</label><div class="ro" id="b_ppan">—</div><span class="help"></span></div>

      <div class="field"><label>Transaction Type</label><div class="ro" id="b_tt">—</div><span class="help"></span></div>
      <div class="field"><label>Currency</label><div class="ro" id="b_cur">—</div><span class="help"></span></div>
      <div class="field"><label for="b_nat">Nature of Supply${req}</label><select id="b_nat" class="bl"><option value="">Select</option>${page.natures.map(n => `<option>${esc(n)}</option>`).join('')}</select><span class="help"></span></div>
      <div class="field"><label for="b_gst">Last 3 Digit GSTIN${req}</label><input id="b_gst" class="bl up" maxlength="3"><span class="help" id="b_gstH">&nbsp;</span></div>

      <div class="field s2"><label for="b_rm">Remark</label><input id="b_rm" class="bl" placeholder="Optional" maxlength="2000"><span class="help"></span></div>
    </div>
    <datalist id="partyList"></datalist>
  </div>
</section>

<section class="panel">
  <div class="panel-head"><h2><i>2</i>Material &amp; GRN</h2><span class="sub" id="matSub"></span></div>
  <div class="split">
    <div>
     <div class="gstrip"><div><span>GRN No.</span><b id="g_no">—</b></div><div><span>GRN Date</span><b id="g_dt">—</b></div><div><span>Challan / Bill No.</span><b id="g_ch">—</b></div><div><span>Vehicle No.</span><b id="g_veh">—</b></div></div>
     <div class="table-wrap"><table>
      <thead><tr><th>SN</th><th>P.O. No.</th><th>Material</th><th>HSN</th><th>Unit</th><th class="n">Challan Qty</th><th class="n">Rec. Qty</th><th class="n">Rate</th><th class="n">Amount</th></tr></thead>
      <tbody id="matRows"></tbody>
      <tfoot><tr><td colspan="5"></td><td class="n" id="matQty">—</td><td class="n" id="matRec">—</td><td></td><td class="n" id="matAmt">—</td></tr></tfoot>
     </table></div>
    </div>
    <div class="sbox">
      <div class="sh"><span>Footer</span><span>Leg.</span><span class="r">Rate</span><span class="r">Value</span></div>
      <div class="srow sub"><span>Material Total</span><span></span><span></span><b id="f_base">0.00</b></div>
      <div class="srow"><span>Basic Excise Duty</span><span class="lg">OQA</span><input id="f_bed" class="bl" type="number" step="any" min="0" aria-label="Basic excise duty per litre"><b id="f_bedV">0.00</b></div>
      <div class="srow"><span>VAT [S]</span><span class="lg">PRA</span><input id="f_vat" class="bl" type="number" step="any" min="0" aria-label="VAT percent"><b id="f_vatV">0.00</b></div>
      <div class="srow"><span>Round Off (+/-)</span><span class="lg">LSA</span><span></span><b id="f_rnd" class="rnd" title="Double-click to edit" tabindex="0">0.00</b></div>
      <div class="srow tot"><span>P.B. Amount</span><span></span><span></span><b id="f_pb">0.00</b></div>
    </div>
  </div>
</section>

<section class="panel passwrap" id="passPanel">
  <div class="panel-head"><h2><i>3</i>Pass</h2><span class="lockmsg">Save the bill to pass it</span><span class="sub">Passed on challan quantity</span></div>
  <div class="split">
    <div class="passgrid">
      <div class="field"><label for="p_date">Pass Date${req}</label><input type="date" id="p_date" class="pl" max="${esc(page.today)}"><span class="help"></span></div>
      <div class="field"><label for="p_tds">TDS Nature${req}</label><select id="p_tds" class="pl"></select><span class="help"></span></div>
      <div class="field"><label for="p_file">Invoice Attachment${req}</label><label class="drop" id="p_drop" tabindex="0"><input type="file" id="p_file" class="pl" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png">⇪ <b id="p_fileN">Attach invoice</b></label><span class="help"></span></div>
    </div>
    <div class="sbox">
      <div class="srow sub"><span>Pass Amount</span><span></span><span></span><b id="s_pass">0.00</b></div>
      <div class="srow sub"><span>TDS On Amount</span><span></span><span></span><b id="s_tdsOn">0.00</b></div>
      <div class="srow"><span>TDS</span><span class="lg">%</span><input id="s_tdsP" class="pl" type="number" step="any" min="0" max="100" aria-label="TDS percent"><b id="s_tds">0.00</b></div>
      <div class="srow"><span>Surcharge on TDS</span><span class="lg">%</span><input id="s_surP" class="pl" type="number" step="any" min="0" max="100" aria-label="Surcharge percent"><b id="s_sur">0.00</b></div>
      <div class="srow"><span>Cess on TDS</span><span class="lg">%</span><input id="s_cesP" class="pl" type="number" step="any" min="0" max="100" aria-label="Cess percent"><b id="s_ces">0.00</b></div>
      <div class="srow tot"><span>Net Balance</span><span></span><span></span><b id="s_net">0.00</b></div>
    </div>
  </div>
  <div class="post" id="post"></div>
</section>

<div class="footer"><div class="in">
  <div class="pend-wrap"><button class="btn" type="button" id="bPend">Pending Pass <span class="cnt" id="pendN">0</span></button><div class="pend-list" id="pendL"></div></div>
  <span class="fnote" id="fnote"></span><span class="grow"></span>
  <a class="btn" href="/entries/new/E8" id="bNew">New</a>
  <button class="btn" type="button" id="bSaveBill">Save Bill</button>
  <button class="btn pass" type="button" id="bPass">✓ Pass Bill</button>
  <button class="btn primary" type="button" id="bSavePass">Save &amp; Pass</button>
</div></div>
<div class="modal" id="modal" role="dialog" aria-modal="true" aria-labelledby="mTitle"><div class="box"><h3 id="mTitle">Pass this bill?</h3><p>After passing, the bill is locked and the voucher is posted.</p><div id="mBody"></div><div class="act"><button class="btn" type="button" id="mNo">Cancel</button><button class="btn pass" type="button" id="mYes">✓ Pass Bill</button></div></div></div>
<div class="toast" id="toast" role="status"></div>
</div>`;
}
