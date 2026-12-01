// The Material In form: pick a Delivery Schedule of the chosen site, take over what the schedule already knows,
// and attach or scan the invoice.
{
  const form=document.querySelector('#entry-form[data-type="E18"]'), dialog=form?.querySelector('[data-mi-dialog]');
  if(dialog) {
    const named=name=>form.elements.namedItem(name), shown=name=>form.querySelector('[data-mi="'+name+'"]');
    const location=form.querySelector('[data-mi-location]'), ds=named('ds'), day=named('day'), quantity=named('litres');
    const rows=dialog.querySelector('[data-mi-rows]'), empty=dialog.querySelector('[data-mi-empty]'), search=dialog.querySelector('[data-mi-search]');
    const summary=form.querySelector('[data-mi-summary]'), dateHint=form.querySelector('[data-mi-date-hint]'), qtyHint=form.querySelector('[data-mi-qty-hint]');
    const figure=value=>Number(value).toLocaleString('en-IN',{maximumFractionDigits:2});
    const indian=value=>/^\d{4}-\d{2}-\d{2}$/.test(value??'')?value.split('-').reverse().join('-'):value??'';
    const fill=(control,value)=>{ control.value=value??''; control.dispatchEvent(new Event('input',{bubbles:true})); control.dispatchEvent(new Event('change',{bubbles:true})); };
    let schedules=[], picked='';

    function clear() {
      fill(ds,''); for(const name of ['number','litres','party','order','material']) shown(name).value='';
      summary.textContent='No Delivery Schedule selected.'; day.disabled=true;
      dateHint.textContent='Select a Delivery Schedule to enable the date.'; fill(quantity,''); qtyHint.textContent='Fetched from the Delivery Schedule once one is selected.';
    }
    function apply(schedule) {
      fill(ds,schedule.id);
      shown('number').value=schedule.number; shown('litres').value=figure(schedule.litres); shown('party').value=schedule.party;
      shown('order').value=schedule.order; shown('material').value=schedule.material;
      summary.textContent='DS Date: '+indian(schedule.day)+(schedule.deliveryLocation?' · '+schedule.deliveryLocation:'');
      // Transport details are suggested from the schedule and its purchase order; each can be changed.
      for(const [name,value] of [['vehicleNo',schedule.vehicle],['transporter',schedule.transporter],['freightType',schedule.freightType]]) if(value) fill(named(name),value);
      // The diesel quantity is the schedule's own; it can be corrected to what was actually received.
      fill(quantity,String(schedule.litres));
      qtyHint.textContent='Scheduled quantity: '+figure(schedule.litres)+' L · change it if the quantity received is different.';
      day.disabled=false; dateHint.textContent='Type the date as DD-MM-YYYY, or pick it.';
      shown('number').dispatchEvent(new Event('change',{bubbles:true}));
      dialog.close(); day.focus();
    }
    function draw() {
      const text=search.value.trim().toLowerCase();
      const list=schedules.filter(row=>!text||[row.number,row.party,row.vehicle,row.order].join(' ').toLowerCase().includes(text));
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
      empty.textContent=schedules.length?'No Delivery Schedule matches that search.':'No Delivery Schedule is waiting to be received at this site.';
    }
    async function open() {
      if(!location.value) { location.focus(); location.reportValidity?.(); summary.textContent='Select a site first.'; return; }
      picked=ds.value; search.value=''; schedules=[]; draw(); empty.hidden=false; empty.textContent='Loading Delivery Schedules…';
      dialog.showModal();
      try {
        const response=await fetch('/entries/material-in/schedules.json?'+new URLSearchParams({site:location.value,day:day.value,record:form.dataset.id}),{headers:{Accept:'application/json'}});
        if(!response.ok) throw Error('Could not load Delivery Schedules. Try again.');
        schedules=(await response.json()).filter(row=>row.selectable); draw(); search.focus();
      } catch(error) { empty.hidden=false; empty.textContent=error.message; }
    }
    form.querySelector('[data-mi-open]').addEventListener('click',open);
    location.addEventListener('change',()=>{ clear(); if(location.value) open(); });
    search.addEventListener('input',draw);
    search.addEventListener('keydown',event=>{ if(event.key==='Enter') { event.preventDefault(); event.stopPropagation(); } });
    for(const button of dialog.querySelectorAll('[data-mi-close]')) button.addEventListener('click',()=>dialog.close());
    dialog.querySelector('[data-mi-apply]').addEventListener('click',()=>{
      const schedule=schedules.find(row=>row.id===picked);
      if(schedule) apply(schedule); else { empty.hidden=false; empty.textContent='Select a Delivery Schedule first.'; }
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
    dialog.addEventListener('close',()=>{ if(!ds.value) summary.textContent='No Delivery Schedule selected.'; });
  }
}
