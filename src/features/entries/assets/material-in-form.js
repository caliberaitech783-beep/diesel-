// The Material In form: pick a Delivery / Diversion Schedule of the chosen site, take over what the schedule already knows,
// and attach or scan the invoice.
{
  const form=document.querySelector('#entry-form[data-type="E18"]'), dialog=form?.querySelector('[data-mi-dialog]');
  if(dialog) {
    const named=name=>form.elements.namedItem(name), shown=name=>form.querySelector('[data-mi="'+name+'"]');
    const location=form.querySelector('[data-mi-location]'), ds=named('ds'), day=named('day');
    const rows=dialog.querySelector('[data-mi-rows]'), empty=dialog.querySelector('[data-mi-empty]'), search=dialog.querySelector('[data-mi-search]');
    const summary=form.querySelector('[data-mi-summary]'), dateHint=form.querySelector('[data-mi-date-hint]');
    // The date is the day the tanker arrived. The purchase order's Delivery Date shows beside it, and a later arrival is flagged.
    let poDelivery=form.querySelector('[data-mi-po-delivery]')?.dataset.miPoDelivery??'';
    const arrival=()=>{
      const late=poDelivery&&day.value>poDelivery?Math.round((Date.parse(day.value)-Date.parse(poDelivery))/864e5):0;
      dateHint.textContent=!poDelivery?'Type the date as DD-MM-YYYY, or pick it.':late?'Arrived '+late+' day'+(late===1?'':'s')+' late · PO Delivery Date '+indian(poDelivery):'PO Delivery Date '+indian(poDelivery);
      dateHint.classList.toggle('mi-late',late>0);
    };
    day.addEventListener('change',arrival); day.addEventListener('input',arrival);
    queueMicrotask(()=>{ if(poDelivery) arrival(); });
    const figure=value=>Number(value).toLocaleString('en-IN',{maximumFractionDigits:2});
    const indian=value=>/^\d{4}-\d{2}-\d{2}$/.test(value??'')?value.split('-').reverse().join('-'):value??'';
    const fill=(control,value)=>{ control.value=value??''; control.dispatchEvent(new Event('input',{bubbles:true})); control.dispatchEvent(new Event('change',{bubbles:true})); };
    let schedules=[], picked='', orderRates=JSON.parse(form.querySelector('[data-mi-order-rates]')?.dataset.miOrderRates||'null');

    // Invoice rates beside the purchase order's: a difference is flagged, never blocked.
    function compareRates() {
      for(const hint of form.querySelectorAll('[data-mi-po]')) {
        const key=hint.dataset.miPo, box=named(key), po=orderRates?.[key];
        const differs=po!==undefined&&box.value!==''&&Math.abs(Number(box.value)-Number(po))>0.005;
        hint.textContent=po===undefined?'':'PO: '+Number(po).toLocaleString('en-IN',{maximumFractionDigits:5})+(differs?' · differs':'');
        hint.classList.toggle('mi-differs',differs); box.classList.toggle('mi-differs',differs);
      }
    }
    function clear() {
      // Rates that came from the purchase order go with it; a typed or invoice-read rate stays.
      for(const box of form.querySelectorAll('[data-from-order]')) { box.value=''; delete box.dataset.fromOrder; }
      orderRates=null; compareRates();
      fill(ds,''); for(const name of ['number','litres','party','order','material']) shown(name).value='';
      summary.textContent='No Delivery / Diversion Schedule selected.'; day.disabled=true;
      dateHint.textContent='Select a Delivery / Diversion Schedule to enable the date.';
    }
    function apply(schedule) {
      fill(ds,schedule.id); orderRates=schedule.rates??null;
      // The purchase order's rates fill the invoice rate boxes that are empty; the invoice, once read or typed, stands over them.
      for(const [key,value] of Object.entries(orderRates??{})) { const box=named(key); if(box&&(box.value===''||box.dataset.fromOrder==='true')) { box.value=String(value); box.dataset.fromOrder='true'; } }
      compareRates();
      shown('number').value=schedule.number; shown('litres').value=figure(schedule.litres); shown('party').value=schedule.party;
      shown('order').value=schedule.order; shown('material').value=schedule.material;
      summary.textContent='DS Date: '+indian(schedule.day)+(schedule.deliveryLocation?' · '+schedule.deliveryLocation:'');
      // Transport details are suggested from the schedule and its purchase order; each can be changed.
      for(const [name,value] of [['vehicleNo',schedule.vehicle],['transporter',schedule.transporter],['freightType',schedule.freightType]]) if(value) fill(named(name),value);
      // The transporter named on the purchase order is fetched from it; the invoice reading does not change it.
      const carrier=named('transporter'); if(carrier) { if(schedule.transporterFromOrder) carrier.dataset.fromPo='true'; else delete carrier.dataset.fromPo; carrier.title=schedule.transporterFromOrder?'Fetched from the purchase order '+schedule.order:''; }
      day.disabled=false; poDelivery=schedule.poDelivery??''; arrival();
      shown('number').dispatchEvent(new Event('change',{bubbles:true}));
      dialog.close(); day.focus();
    }
    function draw() {
      const text=search.value.trim().toLowerCase();
      const line=row=>[row.number,row.party,row.vehicle,row.order].join(' ');
      const list=globalThis.dieselSmart?globalThis.dieselSmart.rank(schedules,line,text):schedules.filter(row=>!text||line(row).toLowerCase().includes(text));
      rows.replaceChildren(...list.map(row=>{
        const line=document.createElement('tr'), radio=Object.assign(document.createElement('input'),{type:'radio',name:'mi-pick',value:row.id,checked:row.id===picked});
        radio.setAttribute('aria-label','Select '+row.number);
        // The picker's own controls are not fields of the entry.
        radio.setAttribute('form','mi-picker');
        const cells=[radio,row.number,indian(row.day),row.party,row.vehicle,figure(row.litres)].map((value,index)=>{
          const cell=document.createElement('td'); if(index===5) cell.className='num'; cell.append(value); return cell; });
        line.append(...cells);
        line.addEventListener('click',()=>{ picked=row.id; radio.checked=true; });
        line.addEventListener('dblclick',()=>apply(row));
        return line;
      }));
      empty.hidden=Boolean(list.length);
      empty.textContent=schedules.length?'No Delivery / Diversion Schedule matches that search.':'No Delivery / Diversion Schedule is waiting to be received at this site.';
    }
    async function open() {
      if(!location.value) { location.focus(); location.reportValidity?.(); summary.textContent='Select a site first.'; return; }
      picked=ds.value; search.value=''; schedules=[]; draw(); empty.hidden=false; empty.textContent='Loading Delivery / Diversion Schedules…';
      dialog.showModal();
      try {
        const response=await fetch('/entries/material-in/schedules.json?'+new URLSearchParams({site:location.value,day:day.value,record:form.dataset.id}),{headers:{Accept:'application/json'}});
        if(!response.ok) throw Error('Could not load Delivery / Diversion Schedules. Try again.');
        schedules=(await response.json()).filter(row=>row.selectable); draw(); search.focus();
      } catch(error) { empty.hidden=false; empty.textContent=error.message; }
    }
    form.querySelector('[data-mi-open]')?.addEventListener('click',open);
    location.addEventListener('change',()=>{ clear(); if(location.value) open(); });
    search.addEventListener('input',draw);
    search.addEventListener('keydown',event=>{ if(event.key==='Enter') { event.preventDefault(); event.stopPropagation(); } });
    for(const button of dialog.querySelectorAll('[data-mi-close]')) button.addEventListener('click',()=>dialog.close());
    dialog.querySelector('[data-mi-apply]').addEventListener('click',()=>{
      const schedule=schedules.find(row=>row.id===picked);
      if(schedule) apply(schedule); else { empty.hidden=false; empty.textContent='Select a Delivery / Diversion Schedule first.'; }
    });

    // A new entry shows the running system time; the saved time is stamped by the server.
    const time=form.querySelector('[data-mi-time]');
    if(time&&form.dataset.rev==='0') {
      const tick=()=>{ time.textContent=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true}).format(new Date()); };
      tick(); setInterval(tick,1000);
    }

    // Invoice: the chosen file is saved with the entry; a QR scan fills what the code holds.
    const file=named('invoiceFile'), fileName=form.querySelector('[data-mi-file]'), note=form.querySelector('[data-mi-scan-note]');
    file.addEventListener('change',()=>{
      const chosen=file.files[0];
      fileName.hidden=!chosen; fileName.textContent=chosen?chosen.name+' · '+(chosen.size/1024).toFixed(1)+' KB':'';
      if(chosen&&chosen.size>5*1024*1024) { note.textContent='Choose a file up to 5 MB.'; file.value=''; fileName.hidden=true; }
    });
    const camera=form.querySelector('[data-mi-camera]'), video=camera.querySelector('video'), scan=form.querySelector('[data-mi-scan]'), stop=form.querySelector('[data-mi-scan-stop]');
    let stream=null, timer=0;
    function stopScan(message) {
      clearInterval(timer); stream?.getTracks().forEach(track=>track.stop()); stream=null; video.srcObject=null;
      camera.hidden=true; stop.hidden=true; scan.hidden=false; if(message) note.textContent=message;
    }
    // A GST e-invoice QR is a signed token whose data holds the invoice number, date and value. Any other code is the invoice number.
    function readCode(value) {
      try {
        const part=value.split('.')[1], body=JSON.parse(decodeURIComponent(escape(atob(part.replace(/-/g,'+').replace(/_/g,'/')))));
        const data=typeof body.data==='string'?JSON.parse(body.data):body.data;
        if(data?.DocNo) {
          fill(named('invoiceNo'),String(data.DocNo).slice(0,60));
          const date=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data.DocDt??''); if(date) fill(named('invoiceDate'),date[3]+'-'+date[2]+'-'+date[1]);
          if(Number(data.TotInvVal)>0) fill(named('invoiceAmount'),String(data.TotInvVal));
          return 'Invoice details read from the QR code. Check them before saving.';
        }
      } catch { /* not an e-invoice code */ }
      fill(named('invoiceNo'),value.trim().slice(0,60));
      return 'QR code read into Invoice No. Check it before saving.';
    }
    scan.addEventListener('click',async()=>{
      if(!('BarcodeDetector' in window)||!navigator.mediaDevices?.getUserMedia) { note.textContent='QR scanning is not supported in this browser. Upload the invoice or type its details.'; return; }
      try {
        const detector=new window.BarcodeDetector({formats:['qr_code']});
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
        video.srcObject=stream; camera.hidden=false; stop.hidden=false; scan.hidden=true; await video.play();
        note.textContent='Camera active. Hold the QR code in view.';
        const started=Date.now();
        timer=setInterval(async()=>{
          try {
            if(video.readyState<2) return;
            const code=(await detector.detect(video))[0]?.rawValue;
            if(code) stopScan(readCode(code)); else if(Date.now()-started>60000) stopScan('No QR code found. Try again closer to the code.');
          } catch { stopScan('Could not read the camera. Upload the invoice instead.'); }
        },300);
      } catch { stopScan('Camera could not start. Allow camera access, or upload the invoice.'); }
    });
    stop.addEventListener('click',()=>stopScan('Camera stopped.'));
    dialog.addEventListener('close',()=>{ if(!ds.value) summary.textContent='No Delivery / Diversion Schedule selected.'; });

    // A new entry starts from the invoice: uploaded, photographed, or left for typing by hand.
    const stage=form.querySelector('[data-mi-stage]'), startNote=form.querySelector('[data-mi-start-note]'), readNote=form.querySelector('[data-mi-read-note]');
    for(const hint of form.querySelectorAll('[data-mi-po]')) named(hint.dataset.miPo).addEventListener('input',compareRates);
    compareRates();
    // A box filled from the invoice stays marked until the person changes it.
    form.addEventListener('input',event=>{ if(event.isTrusted) { event.target.classList?.remove('mi-filled'); delete event.target.dataset?.fromOrder; } });
    const reveal=message=>{ stage.dataset.miStage='form'; readNote.textContent=message??''; };
    const attach=chosen=>{ const list=new DataTransfer(); list.items.add(chosen); file.files=list.files; file.dispatchEvent(new Event('change',{bubbles:true})); };
    const encoded=chosen=>new Promise((resolve,reject)=>{ const reader=new FileReader(); reader.onload=()=>resolve(String(reader.result).split(',')[1]??''); reader.onerror=()=>reject(reader.error); reader.readAsDataURL(chosen); });
    async function matchSchedule(vehicle) {
      const response=await fetch('/entries/material-in/schedules.json?'+new URLSearchParams({vehicle,day:day.value,record:form.dataset.id}),{headers:{Accept:'application/json'}});
      const found=response.ok?await response.json():[];
      if(found.length!==1) return found.length?'Several Delivery / Diversion Schedules match vehicle '+vehicle+'. Select the site and pick one.':'No waiting Delivery / Diversion Schedule matches vehicle '+vehicle+'. Select the site and pick one.';
      location.value=found[0].receivingSite; apply(found[0]);
      return 'Delivery / Diversion Schedule '+found[0].number+' matched by vehicle '+vehicle+'.';
    }
    // A phone photo is far larger than reading needs: it is brought down to a clear, light JPEG before it is sent and attached.
    async function lighter(chosen) {
      if(!/^image\//.test(chosen.type)||chosen.size<1500000||!window.createImageBitmap) return chosen;
      try {
        const picture=await createImageBitmap(chosen), scale=Math.min(1,2200/Math.max(picture.width,picture.height));
        const canvas=document.createElement('canvas'); canvas.width=Math.round(picture.width*scale); canvas.height=Math.round(picture.height*scale);
        canvas.getContext('2d').drawImage(picture,0,0,canvas.width,canvas.height);
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.85));
        return blob&&blob.size<chosen.size?new File([blob],chosen.name.replace(/\.[^.]*$/,'')+'.jpg',{type:'image/jpeg'}):chosen;
      } catch { return chosen; }
    }
    async function readInvoice(chosen,busy) {
      if(chosen.size>5*1024*1024) { busy.textContent='Choose a file up to 5 MB.'; busy.classList.remove('scan-busy'); return false; }
      busy.textContent='Reading the invoice… this can take up to a minute.'; busy.classList.add('scan-busy'); form.classList.add('scan-reading');
      let result;
      try {
        const response=await fetch('/entries/material-in/invoice.json',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({name:chosen.name,data:await encoded(chosen)})});
        result=response.ok?await response.json():{read:false,reason:'unreadable'};
      } catch { result={read:false,reason:'unreadable'}; }
      busy.textContent=''; busy.classList.remove('scan-busy'); form.classList.remove('scan-reading');
      if(!result.read) { reveal(result.reason==='photo'?'The photo is attached. Photo reading is switched off on this server, so enter the details by hand.':'The file is attached, but its details could not be read. Enter them by hand.'); return true; }
      let matched='';
      try { if(result.details.vehicleNo) matched=' '+await matchSchedule(result.details.vehicleNo); } catch { /* the person picks the schedule */ }
      // The invoice's own details stand over what the schedule suggested.
      let count=0;
      // The invoice prints its quantity in kilolitres; the form takes litres.
      if(Number(result.details.invoiceKl)>0) { result.details.invoiceQty=Math.round(Number(result.details.invoiceKl)*100000)/100; delete result.details.invoiceKl; }
      for(const [key,value] of Object.entries(result.details)) { const box=named(key); if(box&&!(box.dataset.fromPo==='true'&&box.value.trim())) { fill(box,String(value)); box.classList.add('mi-filled'); delete box.dataset.fromOrder; count++; } }
      compareRates();
      reveal(count+' details filled from the invoice and highlighted. Read by '+(result.by==='gemini'?'Gemini':'the built-in reader')+'. Check each one before saving.'+matched);
      return true;
    }
    const upload=form.querySelector('[data-mi-start-upload]'), snap=form.querySelector('[data-mi-start-camera]');
    // Uploading and photographing work the same way: the file is read, attached, and the form opens.
    for(const picker of [upload,snap]) picker?.addEventListener('change',async()=>{
      const taken=picker.files[0]; if(!taken) return;
      startNote.textContent='Preparing the file…'; startNote.classList.add('scan-busy');
      const chosen=await lighter(taken);
      if(await readInvoice(chosen,startNote)) attach(chosen);
    });
    form.querySelector('[data-mi-start-manual]')?.addEventListener('click',()=>reveal(''));
    // An invoice PDF attached inside the form is read the same way.
    file.addEventListener('change',event=>{ const chosen=file.files[0]; if(event.isTrusted&&chosen&&chosen.size<=5*1024*1024) readInvoice(chosen,readNote); });
  }
}

// Gate Entry Time: only digits are typed; the ":" comes by itself. 0945 reads 09:45, and a first digit of 2 to 9 is an
// hour on its own, so 945 reads 09:45 too.
{
  const time=document.querySelector('#entry-form [data-mi-time]');
  const shape=value=>{
    let digits=value.replace(/\D/g,'');
    if (/^[2-9]/.test(digits)) digits='0'+digits;
    digits=digits.slice(0,4);
    return digits.length>2?digits.slice(0,2)+':'+digits.slice(2):digits;
  };
  time?.addEventListener('keydown',event=>{ if (event.key.length===1&&!/\d/.test(event.key)&&!event.ctrlKey&&!event.metaKey) event.preventDefault(); });
  time?.addEventListener('input',event=>{
    const shaped=shape(time.value);
    // Deleting the ":" deletes the digit before it, so backspace never gets stuck.
    if (event.inputType==='deleteContentBackward'&&time.value.length===2&&shaped.length===2&&/:$/.test(time.dataset.last??'')) time.value=shaped.slice(0,1);
    else if (shaped!==time.value) time.value=shaped;
    time.dataset.last=time.value;
  });
}
