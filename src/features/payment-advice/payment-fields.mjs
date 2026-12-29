import { treasuryStep, waitsFor } from './treasury-people.mjs';
import { rupeesInWords } from '../entries/assets/purchase-order-totals.js';
import { statusTone } from '../entries/status-tone.mjs';
import { paymentAllocations, paymentReferences } from './payment-references.mjs';
import { accountVendors } from '../entries/account-vendors.mjs';
import { entryDayMin } from '../entries/entry-rules.mjs';
import { locations } from '../entries/site-locations.mjs';
import { paymentLocation } from './payment-sites.mjs';
import { tdsRowFor } from '../entries/assets/purchase-order-rates.js';
import { formatIndentNumber } from '../entries/indent-details.mjs';
import { istDateTime } from '../date-format/date-format.mjs';
import { bankWarning } from './bank-check.mjs';
import { companyBanks } from './company-banks.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const money = value => typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}) : '—';
const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value??'') ? value.split('-').reverse().join('-') : '—';
const shown = value => esc(value || '—');
const files = list => list?.length ? `<ul class="advice-files">${list.map(file=>`<li><a href="/entries/file/${esc(file.id)}">${esc(file.name)}</a></li>`).join('')}</ul>` : '<p class="advice-helper">No supporting documents attached.</p>';
const read = (label,value,attrs='') => `<div class="advice-field"><span>${esc(label)}</span><strong ${attrs}>${shown(value)}</strong></div>`;
const section = (number,title,body) => `<section class="advice-section"><h2><span>${number}</span>${title}</h2>${body}</section>`;

export function paymentHeading() {
  return '<div class="advice-heading"><span class="advice-mark" aria-hidden="true">PA</span><div><p>Finance &amp; Accounts</p><h1>Payment advice</h1></div></div>';
}

export function paymentAdviceFields(actor,doc,meta,rows,{editable=false,treasury=false,approving=false}={}) {
  const listed=meta.paymentAccounts??Object.fromEntries(accountVendors.map(row=>[row.name,{name:row.name,tdsNature:row.tdsNature,tdsPayee:row.tdsPayee}]));
  // Each party carries its TDS rate from the Tax Master (TDS), found by its TDS nature and payee category.
  // The Tax Master (TDS) records offered under TDS nature, each once by its label.
  const natures=[...new Map((actor.tdsRates??[]).filter(row=>row.label).map(row=>[row.label,row])).values()];
  const accounts=Object.fromEntries(Object.entries(listed).map(([key,found])=>{
    // What is saved for the party in the Account Master stands over the company workbook: bank details and TDS answers.
    const live=actor.accountBanks?.[found.name]??actor.accountBanks?.[key],row=live?{...found,...live}:found;
    const rule=tdsRowFor(actor.tdsRates,{nature:row.tdsNature,payee:row.tdsPayee});
    return [key,rule?{...row,tdsRate:rule.rate,tdsRule:rule.label}:row];
  }));
  // A new advice opens with no location chosen, so no references are offered until one is picked.
  const chosenLocation=doc.data.location??(doc.rev?paymentLocation(doc.site):'');
  const available=editable&&chosenLocation?paymentReferences(doc,rows).map(row=>({...row,site:doc.site,siteName:doc.site,location:paymentLocation(doc.site)})):[];
  let saved=doc.data.references;
  if(typeof saved==='string'){try{saved=JSON.parse(saved);}catch{saved=[];}}
  const sourceInfo=id=>{
    const current=available.find(source=>source.id===id);if(current)return current;
    const source=rows.find(row=>row.id===id);return source?{number:source.type==='E8'?source.data.bill:source.number,
      day:source.type==='E8'?source.data.billDate:source.day,supplier:source.result.supplier??source.data.supplier}:{};
  };
  const allocations=paymentAllocations(doc);
  const selected=(editable||!allocations.length)&&Array.isArray(saved)&&saved.length?saved.map(row=>({...row,...sourceInfo(row.reference)}))
    :paymentAllocations(doc).map(row=>({...available.find(source=>source.id===row.reference),...row}));
  const r=['Draft','Returned'].includes(doc.status)?{}:doc.result;
  const supplier=r.supplier??selected[0]?.supplier??rows.find(row=>row.id===doc.data.po)?.data.supplier??doc.data.party;
  const party=accounts[supplier], amount=r.amount;
  // The record numbers behind a reference: the bill's or order's own number (it opens on click) and the PO it is against.
  const linkOf=id=>{const source=rows.find(row=>row.id===id);if(!source)return {};
    const grn=source.type==='E8'?rows.find(row=>row.id===source.data?.grn):null,order=source.type==='E2'?source:rows.find(row=>row.id===(grn?.data?.po??source.data?.po));
    return {entryNumber:source.number??'',poNumber:order?.number??''};};
  const initial=selected.map(row=>({reference:row.reference??row.id,kind:row.kind,amount:row.amount,number:row.number,module:row.kind==='Bill'?'Purchase bill':row.module??'Purchase order',day:row.day,...linkOf(row.reference??row.id)}));
  // Every party of the Account Master is offered, by name.
  const parties=Object.keys(accounts).sort((first,second)=>String(accounts[first].name??first).localeCompare(String(accounts[second].name??second)));
  if(supplier&&!parties.includes(supplier))parties.push(supplier);
  const state=doc.status==='Posted'?'Paid · UTR confirmed':doc.status;
  const modes=['RTGS','NEFT','IMPS','Cheque','Cash'];
  const info=`<div class="advice-grid advice-grid-4">
    ${!editable?read('Location',chosenLocation):doc.rev?read('Location',chosenLocation)+`<input type="hidden" name="location" value="${esc(chosenLocation)}">`
      :`<label>Location <b class="advice-required">*</b><select name="location" data-payment-location required><option value="">Select location</option>${locations.map(place=>`<option value="${esc(place.name)}"${place.name===chosenLocation?' selected':''}>${esc(place.name)}</option>`).join('')}</select></label>`}
    ${editable?`<label>Date <b class="advice-required">*</b><input name="day" type="date" required value="${esc(doc.day)}" min="${esc(entryDayMin(actor.businessDay??doc.day,doc))}" max="${esc(actor.businessDay??doc.day)}"></label>`:read('Date',date(doc.day))}
    ${read('Doc type','PAYMENT')}

    ${editable?`<label class="advice-wide">Party name <b class="advice-required">*</b><select data-payment-party required><option value="">Select party</option>${parties.map(key=>{ const known=accountVendors.find(vendor=>vendor.name===key), extra=[known?.code?'A/C '+known.code:'',known?.city].filter(Boolean).join(' · ');
      return `<option value="${esc(key)}"${extra?` data-extra="${esc(extra)}"`:''}${key===supplier?' selected':''}>${esc(accounts[key]?.name??key)}</option>`; }).join('')}</select></label>`:read('Party name',party?.name??supplier)}
    ${read('TDS payee category',party?.tdsPayee,'data-payment-payee')}${editable&&natures.length?`<label>TDS nature<select name="tdsNature" data-payment-nature-pick><option value="" data-rate="">Select…</option>${natures.map(row=>`<option value="${esc(row.label)}" data-rate="${esc(row.rate)}"${row.label===(doc.data.tdsNature??accounts[supplier]?.tdsRule)?' selected':''}>${esc(row.label)} · ${esc(row.rate)}%</option>`).join('')}</select></label>`
      :read('TDS nature',doc.data.tdsNature??party?.tdsNature,'data-payment-nature')}${read('Vendor bank name',party?.bankName,'data-payment-bank-name')}
    ${read('Vendor IFSC code',party?.ifsc,'data-payment-ifsc')}${read('Account type',party?.accountType,'data-payment-account-type')}${read('Account number',party?.accountNo,'data-payment-account-no')}
    </div>${editable?'<p class="advice-helper" data-payment-location-note role="status"></p>':''}${(()=>{const warn=doc.status!=='Posted'&&bankWarning(supplier,actor.accountBanks?.[supplier],rows);return warn?`<p class="advice-bank-warning" role="alert">${esc(warn)}</p>`:'';})()}`;
  const referenceTable=`<div class="advice-scroll"><table class="advice-reference-table"><thead><tr><th>Reference Module</th><th>Reference No.</th><th>Purchase Order No.</th><th class="number">Amount to Be Paid (₹)</th><th class="number">Amount to Debit (₹)</th>${editable?'<th><span class="sr-only">Actions</span></th>':''}</tr></thead>
    <tbody data-payment-selected>${!initial.length&&doc.result?.onAccount?`<tr><td colspan="5">On account · no bill or purchase order</td></tr>`:''}${initial.map(row=>`<tr><td>${esc(row.module)}</td><td>${row.entryNumber?`<span class="doc-open" data-number="${esc(row.entryNumber)}" title="Click for a quick view · double-click to open">${shown(row.number??row.entryNumber)}</span>`:shown(row.number??rows.find(source=>source.id===row.reference)?.number)}</td><td>${shown(row.poNumber)}</td><td class="number">${money(Number(available.find(source=>source.id===row.reference)?.balance??row.amount))}</td><td class="number">${money(Number(row.amount))}</td>${editable?`<td><button type="button" data-payment-remove="${esc(row.reference)}">Remove</button></td>`:''}</tr>`).join('')}</tbody></table></div>`;
  // Ledger balance: the party's opening, debits, credits and current balance in a window beside the advice.
  const ledgerButton=`<button type="button" class="ledger-open" data-ledger-open data-ledger-party="${esc(supplier??'')}" aria-controls="party-ledger" aria-expanded="false">Ledger balance</button>`;
  const references=`${editable?'<div class="advice-reference-launch"><button type="button" class="primary" data-payment-open>＋ Select references</button><span data-payment-reference-count role="status"></span><button type="button" data-payment-refresh>Refresh balances</button>'+ledgerButton+'</div>':'<div class="advice-reference-launch">'+ledgerButton+'</div>'}
    <p class="advice-helper">${editable?'References of every location are listed. One advice pays one vendor, at any of its sites; each reference keeps its own site. To pay on account, select none, type the amount; the narration says why.':'Allocations saved with this advice; the gross amount includes TDS retained from the supplier payment.'}</p>
    <input type="hidden" name="party" value="${esc(supplier??'')}"${editable?'':' disabled'}><input type="hidden" name="references" value="${esc(JSON.stringify(initial.map(({reference,kind,amount})=>({reference,kind,amount}))))}"${editable?'':' disabled'}>${referenceTable}`;
  // Basic and TDS for each reference: a bill shows the basic its TDS was taken on when it was passed; an advance PO, the
  // basic the Basic amount for TDS box is suggested from. Redrawn in the browser as references change.
  const basicRows=initial.map(row=>({...available.find(source=>source.id===row.reference),...row}));
  const basicTable=`<div class="advice-scroll advice-basic" data-payment-basic><table class="advice-reference-table"><caption>Basic amount and TDS</caption><thead><tr><th>Reference</th><th class="number">Bill / PO amount (₹)</th><th class="number">Basic amount for TDS (₹)</th><th class="number">TDS taken (₹)</th><th>When</th><th class="number">Paying now (₹)</th></tr></thead>
    <tbody data-payment-basic-rows>${basicRows.length?basicRows.map(row=>`<tr><td>${shown(row.number)}</td><td class="number">${money(Number(row.kind==='Bill'?row.billAmount??row.total:row.total))}</td><td class="number">${row.basic>0?money(Number(row.basic)):'—'}</td><td class="number">${row.kind==='Bill'?money(Number(row.billTds??0)):'On this advice'}</td><td>${row.kind==='Bill'?'When the bill was passed':'On this advance'}</td><td class="number">${money(Number(row.amount))}</td></tr>`).join(''):'<tr><td colspan="6">Select references to see their basic amount and TDS.</td></tr>'}</tbody></table>
    <p class="advice-helper">TDS 194Q is taken once per purchase order, on the basic amount only (without excise and VAT), at the advance or the bill, whichever is first. A bill is paid at its amount less the TDS taken on it.</p></div>`;
  const typed=(name,label)=>editable?`<input type="number" name="${name}" min="0" step="0.01" value="${esc(doc.data[name]??'')}" aria-label="${label}"${name==='tds'&&doc.data.tds!==undefined&&doc.data.tdsPercent!==undefined&&Number(doc.data.tds)===Math.round(Number(doc.data.tdsBase)*Number(doc.data.tdsPercent)/100)?' data-auto="true"':''}>`:money(Number(name==='tds'?r.tds:r[name]??0));
  const deducted=r.tds===undefined?undefined:Number(r.tds)+Number(r.surcharge??0)+Number(r.cess??0);
  // Amount and TDS on one line: what is debited, the rate and base it is taxed on, and the TDS itself.
  const deduction=`<div class="advice-grid advice-amounts">
    ${editable?`<label>Amount to debit (₹)<input name="amount" type="number" step="0.01" min="0.01" data-payment-amount value="${esc(initial.length?'':doc.data.amount??'')}"><small class="advice-figure" data-figure-for="amount" aria-live="polite"></small></label>`:read('Amount to debit (₹)',money(amount))}
    <div class="advice-field"><span>TDS %</span><strong data-payment-rate>${(doc.data.tdsPercent??r.tdsRate)===undefined?'—':esc(doc.data.tdsPercent??r.tdsRate)+'%'}</strong></div>
    ${editable?`<label title="For an advance against a purchase order: its basic value, without excise and VAT. TDS 194Q is worked on it once; the PO's bills then deduct TDS only on the basic left over.">Basic amount for TDS (₹) · advance<input type="number" name="tdsBasic" min="0" step="0.01" value="${esc(doc.data.tdsBasic??'')}" placeholder="Fetched for a PO · type for others" aria-label="Basic amount for TDS"><small class="advice-figure" data-figure-for="tdsBasic" aria-live="polite"></small></label>`
      :r.tdsBasic!==undefined?read('Basic amount for TDS (₹) · advance',money(Number(r.tdsBasic))):''}
    <div class="advice-field"><span>TDS deductible amount (₹)</span><strong data-payment-base>${money(Number(r.tdsRate??doc.data.tdsPercent)>0||Number(r.tds)>0?Number(doc.data.tdsBase??r.tdsBase):0)}</strong></div>
    ${editable?`<label>TDS amount (₹)${typed('tds','TDS amount')}<small class="advice-figure" data-figure-for="tds" aria-live="polite"></small></label>`:read('TDS amount (₹)',typed('tds','TDS amount'))}
    <div class="advice-field advice-net"><span>Net amount</span><strong data-payment-net aria-live="polite">₹ ${money(r.net)}</strong><small class="advice-words" data-payment-net-words>${Number(r.net)>0?esc(rupeesInWords(r.net)):''}</small></div></div>${basicTable}
    ${editable?`<input type="hidden" name="tdsPercent" value="${esc(doc.data.tdsPercent??'')}"><input type="hidden" name="tdsBase" value="${esc(doc.data.tdsBase??'')}">`:''}
    <p class="advice-helper" data-payment-calculation role="status">${editable?'Select references to calculate the payment. The TDS amount is fetched; type an amount to change it.':doc.data.tdsPercent!==undefined?'TDS at '+esc(doc.data.tdsPercent)+'% from the Tax Master (TDS).':r.tdsWorked!==undefined?'TDS amount typed by Accounts; the worked-out amount was ₹ '+money(r.tdsWorked)+'.':r.tdsRuleRef?'Calculated from the approved Tax Master (TDS) revision '+esc(r.tdsRuleRevision)+'.':'Deduction retained from the saved advice.'}</p>`;
  // The company's bank accounts from the Bank Master, offered for Cash / Bank and for the paying bank.
  const bankList=`<datalist id="pa-company-banks">${(actor.companyBanks??companyBanks()).map(row=>`<option value="${esc(row.value)}" label="${esc(row.label)}"></option>`).join('')}</datalist>`;
  // What the preparer knows of the payment sits with the UTR; Treasury confirms it after approval.
  const payDetails=editable?`<div class="advice-grid advice-grid-4"><label>Mode<select name="mode" data-payment-mode><option value="">Select…</option>${modes.map(mode=>`<option${mode===doc.data.mode?' selected':''}>${mode}</option>`).join('')}</select></label>
    <label>Cash / Bank<input name="bank" data-smart maxlength="160" list="pa-company-banks" value="${esc(doc.data.bank??'')}" placeholder="Select a bank account from the Bank Master"></label>${bankList}
    </div>
    <label class="advice-remarks">Narration<textarea name="narration" maxlength="2000" rows="2" data-payment-narration${doc.data.narration?' data-edited="true"':''}>${esc(doc.data.narration??'')}</textarea></label>`
    // The UTR is Treasury's: it is typed below, after the payment is made, not shown here.
    :(r.utr||r.confirmedAt?'':`<div class="advice-grid advice-grid-4">${read('Mode',doc.data.mode)}${read('Cash / Bank',doc.data.bank)}</div>`)
      +`<div class="advice-two">${read('Narration',doc.data.narration)}${read('Remarks',doc.data.remarks)}</div>`+files(doc.data.evidence);
  // The mode and the bank: filled at the Treasury approval, and open to change when the payment is saved.
  const plan=r.treasuryPlan??{}, payMode=plan.mode??doc.data.mode;
  // The one who releases an approved payment may leave every box as it is: the mode and bank were chosen at the Treasury approval.
  const free=treasury&&!approving&&Boolean(plan.bank), must=free?'<small>(optional)</small>':'<b class="advice-required">*</b>', needed=free?'':' required';
  const modeBox=`<label>Payment mode ${must}<select name="paymentMode"${needed}><option value="">Select bank payment mode</option>${['RTGS','NEFT','IMPS','Cheque'].map(mode=>`<option${mode===payMode?' selected':''}>${mode}</option>`).join('')}</select></label>
    <label class="advice-wide">Paying bank (ledger the payment voucher credits) ${must}<span class="advice-clearable"><input name="paymentBank" data-smart${needed} maxlength="160" list="pa-company-banks" value="${esc(plan.bank??doc.data.bank??'')}" placeholder="Select the bank account paid from (Bank Master)"></span></label>`;
  const notesBox=`<label class="advice-remarks">Treasury notes <small>(optional)</small><textarea name="paymentNotes" maxlength="2000" rows="2">${esc(plan.notes??'')}</textarea></label>`;
  // Where the advice stands after its approval: who approved, who gave the Treasury approval, whom it waits for.
  const step=actor.treasuryPeople?treasuryStep(doc):null;
  const trail=r.treasuryApprovedBy||step?`<p class="advice-helper">${esc([r.paymentApprovedBy&&'Approved by '+r.paymentApprovedBy,r.treasuryApprovedBy&&'Treasury approved by '+r.treasuryApprovedBy+(plan.bank?' ('+plan.mode+' from '+plan.bank+')':''),step==='approve'&&'Waiting for the Treasury approval of '+waitsFor(step),step==='pay'&&'Waiting for '+waitsFor(step)+' to enter the UTR and the payment date'].filter(Boolean).join(' · '))}</p>`:'';
  const back='<label class="advice-remarks">Reason for sending back<input name="reason" maxlength="2000" placeholder="Required only when sending the advice back"></label>';
  const utrForm=approving?`<p class="advice-helper">Choose the payment mode and the paying bank, then approve the payment of ₹ ${money(r.net)}. ${esc(waitsFor('pay'))} then enters the UTR and the payment date.</p><div class="advice-grid">${modeBox}</div>${bankList}${notesBox}${back}`:treasury?`<p class="advice-helper">Record the bank reference after making the approved payment of ₹ ${money(r.net)}. Confirming records the payment in Diesel.${free?' Every box here is optional.':''}</p>
    <div class="advice-grid">${modeBox}
    <label>Ch/Ref No. (bank UTR) <small>(optional)</small><input name="utr" minlength="5" maxlength="40" pattern="[A-Za-z0-9-]{5,40}" autocomplete="off" value="${esc(doc.data.utrNo??'')}" placeholder="Enter bank reference"></label>
    <label>Ch/Ref date <small>(optional)</small><input name="paymentDate" type="date" min="${esc(doc.day)}" max="${esc(actor.businessDay??doc.day)}" value="${esc(actor.businessDay??doc.day)}"></label></div>${editable?'':bankList}
    <p class="advice-helper" data-utr-hint role="status"></p>
    <label class="advice-remarks">Payment evidence <small>(optional)</small><input name="utrEvidence" type="file" multiple accept="application/pdf,image/png,image/jpeg"><small>PDF, PNG or JPEG · up to 5 MB each</small></label>
    ${notesBox}
    ${actor.treasuryPeople?back:'<label class="advice-remarks">Reason to return to Accounts<input name="reason" maxlength="2000" placeholder="Required only when returning an unpaid advice"></label>'}`
    :r.utr||r.confirmedAt?`<div class="advice-grid">${read('Bank UTR / reference',r.utr||'Not entered')}${read('Payment date',date(r.paymentDate))}${read('Payment mode',r.paymentMode)}${read('Paying bank / account reference',r.paymentBank)}${read('Confirmed by',r.confirmedBy)}${read('Confirmed at',r.confirmedAt?istDateTime(r.confirmedAt)+' IST':'')}${r.bankCharges?read('Bank charges (₹)',money(r.bankCharges)):''}${read('Payment voucher',r.paymentVoucher?.number??r.paymentVoucherMissing)}${r.tdsVoucher?read('TDS voucher',r.tdsVoucher.number):''}</div>${files(doc.data.utrEvidence)}${read('Treasury notes',r.paymentNotes)}`
    :step?'':`<p class="advice-helper">${doc.status==='Awaiting Treasury'?'Approved and awaiting Treasury confirmation.':'Treasury confirms the UTR after the advice is approved.'}</p>`;
  const summary=`<div class="advice-summary" aria-live="polite"><div><span>Amount to debit</span><strong data-payment-gross>₹ ${money(amount)}</strong></div><div><span>TDS</span><strong data-payment-summary-tds>₹ ${money(deducted)}</strong></div><div class="advice-net"><span>Net amount</span><strong data-payment-net>₹ ${money(r.net)}</strong></div></div>`;
  const dialog=editable?`<dialog class="advice-reference-dialog" data-payment-dialog aria-labelledby="payment-reference-title"><header><h2 id="payment-reference-title">Reference selection</h2><button type="button" data-payment-close aria-label="Close reference selection">×</button></header>
    <div class="advice-dialog-toolbar"><div class="advice-segmented" aria-label="Reference module"><button type="button" data-payment-kind="Bill" aria-pressed="false">Bill</button><button type="button" data-payment-kind="Order" aria-pressed="true">Purchase order</button></div><label>Search references<input type="search" data-payment-search placeholder="Reference number or module"></label></div>
    <div class="advice-scroll"><table class="advice-reference-table"><thead><tr><th>Reference No.</th><th>Location</th><th>Site</th><th>Module / date</th><th class="number">Amount (₹)</th><th class="number">Paid / adjusted (₹)</th><th class="number">Pending advice (₹)</th><th class="number">Available balance (₹)</th><th>Select</th><th class="number">Selected amount (₹)</th></tr></thead><tbody data-payment-options></tbody></table></div>
    <p class="advice-helper" data-payment-empty role="status"></p><footer><span data-payment-dialog-total aria-live="polite"></span><div><button type="button" data-payment-close>Cancel</button><button type="button" class="primary" data-payment-apply>Add selected</button></div></footer></dialog>`:'';
  return `<div class="advice-sheet" data-payment-advice data-editable="${editable}"${editable?` data-payment-records="${esc(JSON.stringify(available))}" data-payment-accounts="${esc(JSON.stringify(accounts))}" data-payment-initial="${esc(JSON.stringify(initial))}"`:''}>
    <header class="advice-hero"><div><p>Finance &amp; Accounts</p><h2>Payment advice</h2><span class="advice-status status-pill ${statusTone(doc.status)}">${esc(state)}</span>${doc.result?.onAccount?' <span class="advice-status advice-on-account">On account</span>':''}</div></header>
    <div class="advice-content">${section('01','Payment advice details',info)}${section('02','Reference details',references)}${section('03','Amount and TDS',deduction)}${editable?`<div hidden>${payDetails}</div>`:section('04','Payment, UTR and attachments',payDetails+trail+utrForm)}</div>
    ${dialog}</div>`;
}
