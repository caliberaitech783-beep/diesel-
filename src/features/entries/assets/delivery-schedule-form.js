// The Delivery / Diversion Schedule form: the purchase order is searched or picked from the chosen location's approved orders
// that still have quantity to schedule. Nothing is offered until a location is chosen.
const form=document.querySelector('#entry-form[data-type="E4"]');
if(form) {
  const location=form.querySelector('[data-dispatch-location]'), open=form.querySelector('[data-dispatch-po-open]'), toggle=form.querySelector('[data-dispatch-po-toggle]');
  const menu=form.querySelector('[data-dispatch-po-rows]'), number=form.querySelector('[data-dispatch-po-number]');
  const message=form.querySelector('[data-dispatch-po-message]'), picker=form.querySelector('.ds-po-picker');
  const po=form.elements.namedItem('po'), quantity=form.elements.namedItem('litres'), day=form.elements.namedItem('day');
  const balance=form.querySelector('[data-dispatch-balance]');
  const figure=value=>Number(value).toLocaleString('en-IN',{maximumFractionDigits:2});
  const hint='Search by PO number or vendor, or select from the list.';
  let request, orders=[], loadedFor='';
  const say=(text,chosen=false)=>{ message.textContent=text; message.classList.toggle('chosen',chosen); };
  const close=()=>{ menu.hidden=true; number.setAttribute('aria-expanded','false'); };
  function clear() {
    po.value=''; number.value=''; quantity.value=''; quantity.removeAttribute('max'); balance.textContent='';
    po.dispatchEvent(new Event('input',{bubbles:true}));
  }
  // While an order is being taken, the events sent for the rest of the form must not be read as fresh typing.
  let choosing=false;
  function choose(order,move=true) {
    choosing=true;
    po.value=order.id; number.value=order.number; quantity.value=String(order.remaining); quantity.max=String(order.remaining);
    balance.textContent='Available to schedule: '+figure(order.remaining)+' L';
    say((order.vendor?order.vendor+' · ':'')+'Available balance: '+figure(order.remaining)+' L',true);
    for(const field of [po,number,quantity]) { field.dispatchEvent(new Event('input',{bubbles:true})); field.dispatchEvent(new Event('change',{bubbles:true})); }
    choosing=false;
    close(); if(move) quantity.focus();
  }
  // A number typed in full is taken as that order, without needing a click on the list.
  const typedOrder=()=>{ const text=number.value.trim().toLowerCase(); return text?orders.find(order=>order.number.toLowerCase()===text):undefined; };
  // The delivery location is one of the chosen location's own sites, or the location itself.
  const delivery=form.querySelector('[data-dispatch-delivery]');
  function narrowDelivery() {
    if(!delivery) return;
    for(const option of delivery.options) if(option.value) option.hidden=option.disabled=Boolean(location.value)&&option.dataset.location!==location.value;
    if(delivery.selectedOptions[0]?.disabled) { delivery.value=''; delivery.dispatchEvent(new Event('change',{bubbles:true})); }
    delivery.disabled=!location.value;
    delivery.options[0].textContent=location.value?'Select delivery location':'Select a location first';
  }
  function draw() {
    const text=po.value?'':number.value.trim().toLowerCase();
    const shown=globalThis.dieselSmart?globalThis.dieselSmart.rank(orders,order=>order.number+' '+order.vendor,text):orders.filter(order=>!text||(order.number+' '+order.vendor).toLowerCase().includes(text));
    menu.replaceChildren(...shown.map(order=>{
      const item=document.createElement('li'), pick=document.createElement('button'), title=document.createElement('strong'), detail=document.createElement('span');
      item.setAttribute('role','presentation'); pick.type='button'; pick.setAttribute('role','option');
      title.textContent=order.number; detail.textContent=(order.vendor?order.vendor+' · ':'')+'bal '+figure(order.remaining)+' L';
      pick.append(title,detail); pick.addEventListener('click',()=>choose(order)); item.append(pick); return item;
    }));
    if(!shown.length) { const none=document.createElement('li'); none.className='ds-po-empty'; none.textContent=orders.length?'No matching purchase orders':'No purchase order with balance for this location.'; menu.append(none); }
  }
  async function load() {
    const key=location.value+'|'+day.value;
    if(loadedFor===key) return;
    request?.abort(); request=new AbortController();
    say('Loading purchase orders…');
    try {
      const response=await fetch('/entries/delivery-schedule/orders.json?'+new URLSearchParams({location:location.value,day:day.value,record:form.dataset.id}),
        {signal:request.signal,headers:{Accept:'application/json'}});
      if(!response.ok)throw Error('Could not load purchase orders. Try again.');
      // Only orders that can still be scheduled are offered.
      orders=(await response.json()).filter(order=>order.selectable); loadedFor=key;
      if(!po.value) say(orders.length?hint:'No purchase order with balance for this location.');
    } catch(error) { if(error.name!=='AbortError'){ orders=[]; say(error.message); } }
  }
  async function show() {
    if(!location.value) { location.focus(); return; }
    await load(); draw(); menu.hidden=false; number.setAttribute('aria-expanded','true');
  }
  function place() {
    const chosen=Boolean(location.value);
    for(const control of [number,open,toggle]) control.disabled=!chosen;
    number.placeholder=chosen?'Type or pick a PO':'Select a location first';
    if(!chosen) say('Choose a location to see its purchase orders.');
  }
  if(menu&&location) {
    place(); narrowDelivery();
    location.addEventListener('change',()=>{ clear(); loadedFor=''; orders=[]; close(); place(); narrowDelivery(); if(location.value) show(); });
    open.addEventListener('click',()=>{ show(); number.focus(); });
    toggle.addEventListener('click',()=>{ if(menu.hidden) { show(); number.focus(); } else close(); });
    number.addEventListener('focus',()=>{ if(!po.value) show(); });
    // Typing searches; text that is not a picked order is never saved as one.
    number.addEventListener('input',async()=>{
      if(choosing) return;
      if(po.value) { po.value=''; quantity.removeAttribute('max'); balance.textContent=''; say(hint); }
      await show();
      const exact=typedOrder(); if(exact) choose(exact,false);
    });
    number.addEventListener('keydown',event=>{
      if(event.key==='Escape') close();
      if(event.key==='ArrowDown') { event.preventDefault(); show().then(()=>menu.querySelector('button')?.focus()); }
      if(event.key==='Enter'&&!menu.hidden&&!po.value) { const first=menu.querySelector('button'); if(first) { event.preventDefault(); event.stopPropagation(); first.click(); } }
    });
    number.addEventListener('blur',()=>{ if(!po.value&&number.value&&!picker.matches(':focus-within')) setTimeout(()=>{
      if(po.value||picker.matches(':focus-within')) return;
      const exact=typedOrder(); if(exact) choose(exact,false); else { number.value=''; say('Pick a purchase order from the list.'); }
    },150); });
    menu.addEventListener('keydown',event=>{
      const buttons=[...menu.querySelectorAll('button')], at=buttons.indexOf(document.activeElement);
      if(event.key==='ArrowDown') { event.preventDefault(); buttons[(at+1)%buttons.length]?.focus(); }
      if(event.key==='ArrowUp') { event.preventDefault(); if(at<=0) number.focus(); else buttons[at-1].focus(); }
      if(event.key==='Escape') { close(); number.focus(); }
    });
    document.addEventListener('click',event=>{ if(!picker.contains(event.target)) close(); });
    day.addEventListener('change',()=>{ loadedFor=''; if(po.value){ clear(); show(); } });
  }
}
