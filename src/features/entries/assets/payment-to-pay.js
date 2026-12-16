// Payment advice › To pay: tick items of one vendor (at any of its sites), see their total, and open a new advice with them.
{
  const panel = document.querySelector('[data-to-pay]');
  if (panel) {
    const picks = [...panel.querySelectorAll('[data-pick]')], bar = panel.querySelector('[data-to-pay-bar]'), summary = panel.querySelector('[data-to-pay-summary]');
    const create = panel.querySelector('[data-to-pay-create]'), message = panel.querySelector('[data-to-pay-message]');
    const search = panel.querySelector('[data-to-pay-search]'), vendor = panel.querySelector('[data-to-pay-vendor]'), place = panel.querySelector('[data-to-pay-location]');
    const rupees = value => '₹ ' + value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const chosen = () => picks.filter(box => box.checked);
    // The first tick fixes the vendor; rows of any other vendor cannot be ticked until it is cleared. Its sites may differ.
    function lock() {
      const first = chosen()[0];
      for (const box of picks) {
        const lockNote = box.parentElement.querySelector('[data-lock]');
        const other = first && box.dataset.supplier !== first.dataset.supplier ? 'other vendor' : '';
        box.disabled = Boolean(other); box.closest('tr').classList.toggle('locked', Boolean(other));
        lockNote.hidden = !other; lockNote.textContent = other ? '🔒 ' + other : '';
      }
      const list = chosen(), total = list.reduce((sum, box) => sum + Number(box.dataset.balance), 0);
      bar.hidden = !list.length;
      if (list.length) {
        const sites = new Set(list.map(box => box.dataset.site)).size;
        summary.textContent = list.length + ' selected · Vendor: ' + first.dataset.vendor + (sites > 1 ? ' · ' + sites + ' sites' : '') + ' · Total balance ' + rupees(total);
        const refs = list.map(box => ({ reference: box.dataset.ref, kind: box.dataset.kind, amount: Number(box.dataset.balance) }));
        create.href = '/entries/new/E3?' + new URLSearchParams({ site: first.dataset.site, refs: JSON.stringify(refs) });
      }
    }
    panel.addEventListener('click', event => {
      const row = event.target.closest('tr.locked');
      if (row && message) {
        const first = chosen()[0];
        message.textContent = '🔒 Vendor differs. This advice is for ' + first.dataset.vendor + '. Clear the selection to start an advice for another vendor.';
      }
    });
    for (const box of picks) box.addEventListener('change', () => { if (message) message.textContent = ''; lock(); });
    panel.querySelector('[data-to-pay-clear]')?.addEventListener('click', () => { for (const box of picks) box.checked = false; lock(); });
    function filter() {
      const text = (search?.value ?? '').trim().toLowerCase(), who = vendor?.value ?? '', where = place?.value ?? '';
      for (const row of panel.querySelectorAll('[data-row]')) {
        row.hidden = Boolean((text && !row.dataset.search.includes(text)) || (who && row.dataset.vendorKey !== who) || (where && row.dataset.location !== where));
      }
    }
    for (const control of [search, vendor, place]) control?.addEventListener('input', filter);
    lock();
  }
}

// Treasury's UTR box: a length unusual for the payment mode is a warning only; a repeated UTR is refused on Confirm.
{
  const utr = document.querySelector('input[name="utr"]'), mode = document.querySelector('select[name="paymentMode"]'), hint = document.querySelector('[data-utr-hint]');
  if (utr && hint) {
    const usual = { RTGS: 22, NEFT: 16, IMPS: 12 };
    const check = () => {
      const length = utr.value.trim().length, want = usual[mode?.value ?? ''];
      hint.textContent = want && length && length !== want ? '⚠ ' + mode.value + ' UTRs are usually ' + want + ' characters; this one has ' + length + '. Check it before confirming. You can still confirm.' : '';
    };
    utr.addEventListener('input', check); mode?.addEventListener('change', check); check();
  }
}
