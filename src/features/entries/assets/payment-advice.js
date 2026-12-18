import { rupeesInWords } from './purchase-order-totals.js';
const sheet=document.querySelector('[data-payment-advice]');
const form=document.querySelector('#entry-form');
if(sheet?.dataset.editable==='true'&&form) {
  let records=JSON.parse(sheet.dataset.paymentRecords),accounts=JSON.parse(sheet.dataset.paymentAccounts);
  let selected=new Map(JSON.parse(sheet.dataset.paymentInitial).map(row=>[row.reference,row]));
  let hadReferences=false,pending=new Map(),kind='Order',timer,previewRequest,referenceRequest,referenceGeneration=0;
  const party=sheet.querySelector('[data-payment-party]'),dialog=sheet.querySelector('[data-payment-dialog]');
  const search=sheet.querySelector('[data-payment-search]'),message=sheet.querySelector('[data-payment-calculation]');
  const field=name=>form.elements.namedItem(name),place=()=>field('location')?.value??'';
  const narration=sheet.querySelector('[data-payment-narration]'),printName=sheet.querySelector('[data-payment-print]');
  const money=value=>Number.isFinite(Number(value))?Number(value).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
  const cash=value=>'₹ '+money(value),day=value=>value?.split('-').reverse().join('-')??'—';
  const text=(selector,value)=>{const node=sheet.querySelector(selector);if(node)node.textContent=value;};
  const cell=(row,value,className)=>{const td=document.createElement('td');td.textContent=value;if(className)td.className=className;row.append(td);return td;};
  const total=map=>Math.round([...map.values()].reduce((sum,row)=>sum+Number(row.amount||0),0)*100)/100;
  const serialized=()=>[...selected.values()].map(row=>({reference:row.reference,kind:row.kind,amount:row.amount}));
  const metadata=id=>records.find(row=>row.id===id);
  // A reference number opens its bill or order: one click shows a quick view (on top of this window), double-click opens it.
  const refCell=(row,source,id)=>{const td=document.createElement('td'),number=source.entryNumber??saved(id)?.entryNumber;
    if(number){const link=document.createElement('span');link.className='doc-open';link.dataset.number=number;link.title='Click for a quick view · double-click to open';link.textContent=source.number??id;td.append(link);}
    else td.textContent=source.number??id;row.append(td);return td;};
  const saved=id=>selected.get(id);
  const notice=(value,error=false)=>{message.textContent=value;message.dataset.error=String(error);};
  // Where the site has no approved deduction rule of its own, the TDS comes from the Tax Master (TDS): the party's
  // rate on the value before VAT, to the whole rupee. It fills the TDS box until Accounts types another amount.
  function fromMaster(result) {
    // The record chosen under TDS nature gives the rate; without that list, the party's own record does.
    const pick=sheet.querySelector('[data-payment-nature-pick]'),chosen=pick?.selectedOptions[0]?.dataset.rate;
    const box=field('tds'),rate=pick?(chosen===''||chosen===undefined?undefined:Number(chosen)):accounts[party.value]?.tdsRate;
    if(!box||!result||result.tdsRuleRef||rate===undefined){
      if(field('tdsPercent')){field('tdsPercent').value='';field('tdsBase').value='';}
      // A fetched amount does not stay behind for a party the master holds no rate for.
      if(box&&result&&box.dataset.auto==='true'){box.value='';delete box.dataset.auto;schedule();}
      return null;
    }
    // TDS is worked on the base the rules settled: the Basic amount for TDS typed for an advance, nil for passed bills.
    const base=rate>0?Number(result.tdsBase??result.valueBeforeVat??result.amount):0,worked=Math.round(base*rate/100);
    field('tdsPercent').value=String(rate);field('tdsBase').value=String(base);
    if(!box.value||box.dataset.auto==='true'){
      const changed=box.value!==String(worked);box.value=String(worked);box.dataset.auto='true';
      if(changed)schedule();
    }
    return {rate,base,worked};
  }
  // Basic amount for TDS: the sum of each selected advance PO's basic value (basic rate × litres), in proportion to
  // what is paid now. It follows the selection: two orders give their two values added, none gives an empty box.
  // A value Accounts typed for the selected orders is kept.
  function suggestBasic() {
    const basicBox=field('tdsBasic');if(!basicBox)return;
    // With no purchase order selected there is no advance, so the box is empty, whoever filled it.
    const orders=[...selected.keys()].some(id=>metadata(id)?.kind==='Order'||selected.get(id)?.kind==='Order');
    // With no purchase order there is nothing to fetch: Accounts types the basic amount (on account), and a value
    // fetched for orders no longer selected is taken away.
    if(!orders){if(basicBox.dataset.suggested==='true')basicBox.value='';delete basicBox.dataset.suggested;delete basicBox.dataset.for;basicBox.title='';return;}
    // Once Accounts edits the fetched value (even clearing it to retype), it is theirs until the selection changes.
    const key=[...selected.keys()].sort().join('|');
    if(basicBox.dataset.edited==='true'&&basicBox.dataset.for===key)return;
    delete basicBox.dataset.edited;basicBox.dataset.for=key;
    if(basicBox.value&&basicBox.dataset.suggested!=='true')return;
    let basic=0,known=true;
    for(const [id,chosen] of selected){const row=metadata(id);if(row?.kind!=='Order')continue;if(!(row.basic>0&&row.total>0)){known=false;break;}basic+=row.basic*Math.min(1,Number(chosen.amount)/row.total);}
    if(known&&basic>0){basicBox.value=(Math.round(basic*100)/100).toFixed(2);basicBox.dataset.suggested='true';basicBox.title='Fetched from the PO basic rate × litres. Change it if the basic value differs.';}
    else {basicBox.value='';delete basicBox.dataset.suggested;basicBox.title='';}
  }
  function summary(result) {
    const master=fromMaster(result);
    text('[data-payment-gross]',result?cash(result.amount):'—');
    const deducted=result?Number(result.tds)+Number(result.surcharge??0)+Number(result.cess??0):0;
    text('[data-payment-summary-tds]',result?cash(deducted):'—');
    text('[data-payment-net]',result?cash(result.net):'—');
    text('[data-payment-net-words]',result&&Number(result.net)>0?rupeesInWords(result.net):'');
    figures();
    // The TDS box shows the fetched amount until Accounts types one.
    if(field('tds'))field('tds').placeholder=result?money(master?master.worked:result.tdsWorked??result.tds):'Fetched';
    text('[data-payment-tds-total]',result?cash(deducted):'—');
    text('[data-payment-rate]',master?master.rate+'%':result?.tdsRate===undefined?'—':result.tdsRate+'%');
    text('[data-payment-base]',master?money(master.base):result?.tdsBase===undefined?'—':money(Number(result.tdsRate)>0||Number(result.tds)>0?result.tdsBase:0));
    summary.master=master;
    text('[data-payment-before-vat]',result?.valueBeforeVat===undefined?'—':money(result.valueBeforeVat));
    text('[data-payment-bank-status]',result?.bank??'—');
  }
  async function preview() {
    clearTimeout(timer);previewRequest?.abort();
    // With no reference the advice is on account: the typed amount is paid to the chosen party.
    suggestBasic();
    const onAccount=!selected.size,typedAmount=Number(field('amount').value);
    if(onAccount&&!(party.value&&typedAmount>0)){if(field('tds')?.dataset.auto==='true'){field('tds').value='';delete field('tds').dataset.auto;}summary(null);notice('Select references, or type the amount to debit to pay on account.');return;}
    const request=new AbortController();previewRequest=request;
    // The remark is compulsory on account; the preview only works the figures out, so it does not wait for one.
    const data=onAccount?{amount:typedAmount,party:party.value,remarks:field('remarks')?.value.trim()||'On account'}:{references:serialized(),amount:total(selected)};
    for(const name of ['tds','surcharge','cess','tdsBasic'])if(field(name)?.value)data[name]=field(name).value;
    const site=metadata([...selected.keys()][0])?.site;
    summary(null);notice('Checking reference balances and calculating deductions…');
    try {
      const response=await fetch('/entries/payment-advice/preview',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
        signal:request.signal,body:JSON.stringify({id:form.dataset.id,day:form.elements.namedItem('day').value,data,...(site?{site}:{})})});
      const body=await response.json();
      if(request.signal.aborted||previewRequest!==request)return;
      if(!response.ok)throw Error(body.error||'The payment preview is unavailable. Refresh the page or sign in again.');
      summary(body.result);
      notice(summary.master?(field('tds').dataset.auto==='true'?'TDS fetched from the Tax Master (TDS) at '+summary.master.rate+'%. Type an amount to change it.':'TDS amount typed by Accounts. The Tax Master (TDS) amount at '+summary.master.rate+'% is ₹ '+money(summary.master.worked)+'.')
        :body.result.tdsWorked!==undefined?'TDS amount typed by Accounts. The fetched amount is ₹ '+money(body.result.tdsWorked)+'.':body.result.tdsRuleRef?'Calculated from approved Tax Master (TDS), revision '+body.result.tdsRuleRevision+'.'
        :document.body.dataset.hosted==='true'&&!document.body.textContent.includes('sample data')?'Calculated by Diesel. Any manual deduction remains subject to Accounts approval.':'Calculated with this workspace’s configured payment rules.');
    } catch(error) {if(!request.signal.aborted)notice(error.message,true);}
  }
  const schedule=()=>{previewRequest?.abort();clearTimeout(timer);summary(null);timer=setTimeout(preview,300);};
  function renderSelected() {
    const body=sheet.querySelector('[data-payment-selected]');body.replaceChildren();
    for(const [id,saved] of selected) {
      const source=metadata(id)??saved,row=document.createElement('tr');
      cell(row,(source.kind??saved.kind)==='Bill'?'Purchase bill':source.module??'Purchase order');refCell(row,source,id);cell(row,source.poNumber??saved.poNumber??'—');
      cell(row,money(source.balance??saved.amount),'number');cell(row,money(saved.amount),'number');
      const button=document.createElement('button');button.type='button';button.textContent='Remove';button.setAttribute('aria-label','Remove '+(source.number??'reference'));
      button.addEventListener('click',()=>{selected.delete(id);renderSelected();schedule();});
      const action=document.createElement('td');action.append(button);row.append(action);body.append(row);
    }
    if(!selected.size){const row=document.createElement('tr'),empty=cell(row,'No bill or purchase order selected. Type the amount to debit to pay on account.');empty.colSpan=6;body.append(row);}
    // Basic amount and TDS of each reference: a bill's was taken when it was passed; an advance's is worked on this advice.
    const basicBody=sheet.querySelector('[data-payment-basic-rows]');
    if(basicBody){basicBody.replaceChildren();
      for(const [id,saved] of selected){const source=metadata(id)??saved,row=document.createElement('tr'),bill=(source.kind??saved.kind)==='Bill';
        cell(row,source.number??id);cell(row,money(bill?source.billAmount??source.total:source.total),'number');cell(row,source.basic>0?money(source.basic):'—','number');
        cell(row,bill?money(source.billTds??0):'On this advice','number');cell(row,bill?'When the bill was passed':'On this advance');cell(row,money(saved.amount),'number');basicBody.append(row);}
      if(!selected.size){const row=document.createElement('tr'),empty=cell(row,'Select references to see their basic amount and TDS.');empty.colSpan=6;basicBody.append(row);}
    }
    form.elements.namedItem('references').value=selected.size?JSON.stringify(serialized()):'';
    field('party').value=party.value;
    // The amount follows the references while there are any; with none, what the person typed stays.
    if(selected.size){field('amount').value=total(selected).toFixed(2);hadReferences=true;}
    else if(hadReferences){field('amount').value='';hadReferences=false;}
    if(field('remarks'))field('remarks').required=!selected.size;
    text('[data-payment-reference-count]',selected.size?selected.size+' reference'+(selected.size===1?'':'s')+' · '+cash(total(selected)):'No references selected');
    const account=accounts[party.value];text('[data-payment-payee]',account?.tdsPayee||'—');text('[data-payment-nature]',account?.tdsNature||'—');
    // The party's bank details, as the Account Master holds them.
    for(const [mark,key] of [['bank-name','bankName'],['ifsc','ifsc'],['account-type','accountType'],['account-no','accountNo']])text('[data-payment-'+mark+']',account?.[key]||'—');
    text('[data-payment-for]',place()||'—');
    const name=account?.name??party.value;
    if(printName&&!printName.dataset.edited)printName.value=name;
    // The narration is written from the choices until the person types their own.
    const loose=Number(field('amount').value);
    if(narration&&!narration.dataset.edited&&!selected.size)narration.value=name&&loose>0?'Being amount paid on account to '+name+' Amt : '+loose.toFixed(2)+(field('mode')?.value?', vide '+field('mode').value:''):'';
    else if(narration&&!narration.dataset.edited)narration.value=selected.size?'Being amount paid against '+name+' '+[...selected].map(([id,saved])=>{
      const source=metadata(id)??saved;return ((source.kind??saved.kind)==='Bill'?'Purchase bill':source.module??'Purchase order')+' No. : '+(source.number??'');
    }).join(', ')+' Amt : '+total(selected).toFixed(2)+(field('mode')?.value?', vide '+field('mode').value:''):'';
  }
  // One advice pays bills or purchase orders, never both: once one kind is ticked the other tab is locked.
  function lockKinds() {
    const chosen=[...pending.values()].map(row=>row.kind??metadata(row.reference)?.kind).find(Boolean);
    if(chosen&&kind!==chosen)kind=chosen;
    sheet.querySelectorAll('[data-payment-kind]').forEach(item=>{
      const other=Boolean(chosen)&&item.dataset.paymentKind!==chosen;item.disabled=other;item.setAttribute('aria-pressed',String(item.dataset.paymentKind===kind));
      item.title=other?'Untick the '+(chosen==='Bill'?'bills':'purchase orders')+' to pay '+(chosen==='Bill'?'purchase orders':'bills')+' instead. One advice pays one or the other.':'';
    });
  }
  function modalTotal() {text('[data-payment-dialog-total]',pending.size+' selected · '+cash(total(pending)));lockKinds();}
  function renderOptions() {
    const body=sheet.querySelector('[data-payment-options]');body.replaceChildren();
    const query=search.value.trim().toLowerCase();
    const visible=records.filter(row=>row.kind===kind&&row.supplier===party.value&&(row.balance>0||pending.has(row.id))
      &&(!query||(globalThis.dieselSmart?globalThis.dieselSmart.match([row.number,row.module].join(' '),query):[row.number,row.module].join(' ').toLowerCase().includes(query))));
    for(const source of visible) {
      const row=document.createElement('tr');refCell(row,source,source.id);cell(row,source.location??'');cell(row,source.siteName??source.site??'');cell(row,(source.kind==='Bill'?'Purchase bill':source.module)+' · '+day(source.day));
      for(const key of ['total','paid','reserved','balance'])cell(row,money(source[key]),'number');
      const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=pending.has(source.id);checkbox.setAttribute('aria-label','Select '+source.number);
      const input=document.createElement('input');input.type='number';input.step='0.01';input.min='0.01';input.max=String(source.balance);input.disabled=!checkbox.checked;
      input.setAttribute('form','payment-reference-editor');
      input.value=checkbox.checked?String(pending.get(source.id).amount):'';input.setAttribute('aria-label','Selected amount for '+source.number);
      const keep=()=>{const had=pending.size;if(checkbox.checked)pending.set(source.id,{reference:source.id,kind:source.kind,amount:input.value});else pending.delete(source.id);modalTotal();if(!had!==!pending.size)lockKinds();};
      checkbox.addEventListener('change',()=>{input.disabled=!checkbox.checked;if(checkbox.checked&&!input.value)input.value=source.balance.toFixed(2);keep();});
      input.addEventListener('input',keep);
      const choice=document.createElement('td'),amount=document.createElement('td');choice.append(checkbox);amount.append(input);row.append(choice,amount);body.append(row);
    }
    text('[data-payment-empty]',visible.length?'':'No eligible '+(kind==='Bill'?'bills':'purchase orders')+' for this party, location and date.');modalTotal();
  }
  async function refresh({open=false}={}) {
    if(!place()){records=[];renderSelected();schedule();notice('Select a location to see its references.');return;}
    const generation=++referenceGeneration;referenceRequest?.abort();const request=new AbortController();referenceRequest=request;
    const button=sheet.querySelector('[data-payment-open]'),refreshButton=sheet.querySelector('[data-payment-refresh]');button.disabled=true;refreshButton.disabled=true;
    try {
      const query=new URLSearchParams({id:form.dataset.id,day:form.elements.namedItem('day').value,...(place()?{location:place()}:{})});
      const response=await fetch('/entries/payment-advice/references?'+query,{headers:{Accept:'application/json'},signal:request.signal});
      const body=await response.json();if(generation!==referenceGeneration)return;
      if(!response.ok)throw Error(body.error||'Reference balances could not be refreshed.');
      records=body.references;
      renderSelected();schedule();
      if(open) {pending=new Map([...selected].map(([id,row])=>[id,{...row}]));lockKinds();renderOptions();dialog.showModal();}
      else notice('Reference balances refreshed. Select references or review the current amounts.');
    } catch(error){if(!request.signal.aborted)notice(error.message,true);}
    finally {if(generation===referenceGeneration){button.disabled=false;refreshButton.disabled=false;}}
  }
  const naturePick=sheet.querySelector('[data-payment-nature-pick]');
  naturePick?.addEventListener('change',schedule);
  party.addEventListener('change',()=>{
    // A newly chosen party brings its own Tax Master (TDS) record; the person may pick another.
    if(naturePick)naturePick.value=[...naturePick.options].some(option=>option.value===accounts[party.value]?.tdsRule)?accounts[party.value].tdsRule:'';
    const previousSupplier=selected.size?metadata([...selected.keys()][0])?.supplier:null;
    if(selected.size&&party.value!==previousSupplier){selected.clear();}
    renderSelected();schedule();
  });
  sheet.querySelector('[data-payment-open]').addEventListener('click',()=>{
    const where=field('location');
    if(!place()){where.focus?.();where.reportValidity?.();notice('Select a location to see its references.',true);return;}
    if(!party.value){party.focus();party.reportValidity();return;}refresh({open:true});
  });
  sheet.querySelector('[data-payment-refresh]').addEventListener('click',()=>refresh());
  sheet.querySelectorAll('[data-payment-close]').forEach(button=>button.addEventListener('click',()=>dialog.close()));
  sheet.querySelectorAll('[data-payment-kind]').forEach(button=>button.addEventListener('click',()=>{
    if(button.disabled)return;kind=button.dataset.paymentKind;sheet.querySelectorAll('[data-payment-kind]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));renderOptions();
  }));
  search.addEventListener('input',renderOptions);
  dialog.addEventListener('click',event=>{if(event.target===dialog){const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)dialog.close();}});
  sheet.querySelector('[data-payment-apply]').addEventListener('click',()=>{
    for(const [id,row] of pending) {
      const source=metadata(id),value=Number(row.amount);
      if(!source||source.supplier!==party.value||!Number.isFinite(value)||value<=0||value>source.balance||Math.abs(value*100-Math.round(value*100))>1e-6){text('[data-payment-empty]','Enter a valid amount within each selected reference’s available balance.');return;}
    }
    if(pending.size>50){text('[data-payment-empty]','Select up to 50 references.');return;}
    if(new Set([...pending.values()].map(row=>row.kind)).size>1){text('[data-payment-empty]','One advice pays bills or purchase orders, not both. Untick one kind, and make a separate advice for it.');return;}
    if(new Set([...pending.keys()].map(id=>metadata(id)?.supplier)).size>1){text('[data-payment-empty]','One payment advice pays one vendor. Its references may be at several sites. Make a separate advice for each vendor.');return;}
    selected=new Map([...pending].map(([id,row])=>[id,{...row,amount:Number(row.amount)}]));followLocation();renderSelected();dialog.close();schedule();
  });
  form.elements.namedItem('day').addEventListener('change',()=>refresh());
  field('tds')?.addEventListener('input',()=>{delete field('tds').dataset.auto;});
  for(const name of ['tds','surcharge','cess','tdsBasic'])field(name)?.addEventListener('input',schedule);
  // A new Basic amount for TDS works the TDS out again from it.
  field('tdsBasic')?.addEventListener('input',event=>{if(event.isTrusted){delete field('tdsBasic').dataset.suggested;field('tdsBasic').dataset.edited='true';}});
  // A fetched basic amount says so under its box; the figures themselves show commas inside the boxes (amount-commas.js).
  function figures(){for(const hint of sheet.querySelectorAll('[data-figure-for]')){const box=field(hint.dataset.figureFor),value=Number(box?.value);
    hint.textContent=box&&box.value!==''&&Number.isFinite(value)&&box.dataset.suggested==='true'?'Fetched from the PO · you can change it':'';}}
  for(const name of ['amount','tds','tdsBasic'])field(name)?.addEventListener('input',figures);
  form.addEventListener('change',figures);figures();
  field('tdsBasic')?.addEventListener('input',()=>{if(field('tds')?.dataset.auto==='true'||!field('tds')?.value){field('tds').value='';field('tds').dataset.auto='true';}});
  // Choosing the location lists the references of every site under it.
  // The advice takes the location of the references it pays: picking references of another location moves the Location box there.
  const locationBox=sheet.querySelector('[data-payment-location]'),locationNote=sheet.querySelector('[data-payment-location-note]');
  const paidLocation=()=>metadata([...selected.keys()][0])?.location??'';
  function followLocation() {
    const paid=paidLocation();
    if(!locationBox||!paid){if(locationNote&&!selected.size)locationNote.textContent='';return;}
    if(locationBox.value!==paid){
      locationBox.value=paid;text('[data-payment-for]',paid);
      if(locationNote)locationNote.textContent='Location set to '+paid+', the location of the selected reference.';
    }
  }
  locationBox?.addEventListener('change',()=>{
    const paid=paidLocation();
    if(paid&&locationBox.value!==paid){locationBox.value=paid;if(locationNote)locationNote.textContent='The location follows the selected reference ('+paid+'). Remove the references to choose another location.';return;}
    if(locationNote)locationNote.textContent='';
    renderSelected();refresh();
  });
  // A smaller amount typed in "Amount to debit" is spread over the selected references, oldest first.
  field('amount').addEventListener('change',()=>{
    const box=field('amount'),typed=Math.round(Number(box.value)*100)/100;
    if(!selected.size){renderSelected();schedule();return;}
    if(!Number.isFinite(typed)||typed<=0){renderSelected();return;}
    const rows=[...selected.entries()].map(([id,row])=>({id,row,source:metadata(id)})).sort((first,second)=>String(first.source?.day??'').localeCompare(String(second.source?.day??'')));
    let left=typed;
    for(const {id,row,source} of rows) {
      const share=Math.round(Math.min(left,Number(source?.balance??row.amount))*100)/100;
      if(share>0)selected.set(id,{...row,amount:share});else selected.delete(id);
      left=Math.round((left-share)*100)/100;
    }
    renderSelected();schedule();
    if(left>0)notice('The amount is more than the unpaid balance of the selected references, so it is set to '+money(total(selected))+'.',true);
  });
  for(const box of [narration,printName])box?.addEventListener('input',()=>{box.dataset.edited='true';});
  field('mode')?.addEventListener('change',renderSelected);
  form.elements.namedItem('evidence')?.addEventListener('change',event=>text('[data-payment-file-names]',[...event.target.files].map(file=>file.name).join(' · ')));
  // The generic entry handler also sees names inside the dialog. Keep its Enter
  // navigation within the modal instead of advancing through the main form.
  dialog.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target.matches('input')){event.preventDefault();event.stopPropagation();}});
  renderSelected();if(selected.size||Number(field('amount').value)>0)schedule();
}

// A × beside a box clears it and puts the cursor back, so the list opens for a new choice.
document.addEventListener('click', event => {
  const button = event.target.closest('[data-clear-input]');
  if (!button) return;
  const box = button.closest('form, section, div')?.querySelector(`[name="${button.dataset.clearInput}"]`) ?? document.querySelector(`[name="${button.dataset.clearInput}"]`);
  if (!box) return;
  box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true })); box.focus();
});
