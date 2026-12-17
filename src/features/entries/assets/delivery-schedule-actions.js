// Edit and Delete for a Delivery / Diversion Schedule: at the end of its row in the records list, and at the foot of a saved schedule.
// Edit opens the schedule's form straight away. Delete asks once in a small window, which also shows why either was refused.
const box=document.querySelector('#schedule-actions');
if(box) {
  const title=box.querySelector('#schedule-actions-title'), number=box.querySelector('[data-schedule-number]');
  const message=box.querySelector('[data-schedule-message]'), confirm=box.querySelector('[data-schedule-confirm]');
  let chosen='';
  function show(source,asking) {
    chosen=source.dataset.record; number.textContent=source.dataset.number;
    title.textContent=asking?'Delete Delivery / Diversion Schedule':'Delivery / Diversion Schedule';
    confirm.hidden=!asking; message.textContent='';
    if(!box.open) box.showModal();
  }
  const buttons=()=>document.querySelectorAll('[data-schedule-edit],[data-schedule-delete],#schedule-actions button');
  async function send(step) {
    for(const button of buttons()) button.disabled=true;
    try {
      const response=await fetch('/entries/delivery-schedule/'+chosen+'/'+step,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
        body:JSON.stringify({actor:document.body.dataset.actor})});
      if(response.status===401) throw Error('You are signed out. Sign in to Pulse again, then try again.');
      const data=await response.json().catch(()=>({}));
      if(!response.ok) throw Error(data.error||'Diesel could not do this just now. Try again in a moment.');
      location.assign(data.url);
    } catch(error) {
      // The reason stays on screen until the person closes the small window.
      confirm.hidden=true; title.textContent=step==='delete'?'Not deleted':'Not opened for editing';
      if(!box.open) box.showModal();
      message.textContent=error.message;
      for(const button of buttons()) button.disabled=false;
    }
  }
  document.addEventListener('click',event=>{
    const edit=event.target.closest('[data-schedule-edit]'), remove=event.target.closest('[data-schedule-delete]');
    const source=(edit??remove)?.closest('[data-record]');
    if(!source) return;
    event.preventDefault();
    if(remove) return show(source,true);
    chosen=source.dataset.record; number.textContent=source.dataset.number; send('edit');
  });
  box.querySelector('[data-schedule-delete-no]').addEventListener('click',()=>box.close());
  box.querySelector('[data-schedule-delete-yes]').addEventListener('click',()=>{ message.textContent='Deleting…'; send('delete'); });
  box.querySelector('[data-schedule-close]').addEventListener('click',()=>box.close());
  // A click outside the small window closes it.
  box.addEventListener('click',event=>{ if(event.target===box) box.close(); });
}
