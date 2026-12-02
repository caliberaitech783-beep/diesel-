// The Delivery Schedule records list: clicking a schedule opens a small window over the list with Edit and Delete.
const box=document.querySelector('#schedule-actions');
if(box) {
  const number=box.querySelector('[data-schedule-number]'), message=box.querySelector('[data-schedule-message]');
  const choose=box.querySelector('[data-schedule-choose]'), confirm=box.querySelector('[data-schedule-confirm]');
  const open=box.querySelector('[data-schedule-open]');
  let chosen='';
  const ask=asking=>{ choose.hidden=asking; confirm.hidden=!asking; };
  document.querySelector('.register-table tbody')?.addEventListener('click',event=>{
    const row=event.target.closest('tr[data-kind="E4"]');
    if(!row || event.target.closest('input,label,button') || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    chosen=row.dataset.record; number.textContent=row.dataset.number; open.href='/entries/record/'+chosen;
    message.textContent=''; ask(false); box.showModal();
  });
  async function send(step) {
    for(const button of box.querySelectorAll('button')) button.disabled=true;
    message.textContent=step==='delete'?'Deleting…':'Opening for editing…';
    try {
      const response=await fetch('/entries/delivery-schedule/'+chosen+'/'+step,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
        body:JSON.stringify({actor:document.body.dataset.actor})});
      if(response.status===401) throw Error('You are signed out. Sign in to Pulse again, then try again.');
      const data=await response.json().catch(()=>({}));
      if(!response.ok) throw Error(data.error||'Diesel could not do this just now. Try again in a moment.');
      location.assign(data.url);
    } catch(error) {
      message.textContent=error.message; ask(false);
      for(const button of box.querySelectorAll('button')) button.disabled=false;
    }
  }
  box.querySelector('[data-schedule-edit]').addEventListener('click',()=>send('edit'));
  box.querySelector('[data-schedule-delete]').addEventListener('click',()=>{ message.textContent=''; ask(true); });
  box.querySelector('[data-schedule-delete-no]').addEventListener('click',()=>ask(false));
  box.querySelector('[data-schedule-delete-yes]').addEventListener('click',()=>send('delete'));
  box.querySelector('[data-schedule-close]').addEventListener('click',()=>box.close());
  // A click outside the small window closes it.
  box.addEventListener('click',event=>{ if(event.target===box) box.close(); });
}
