import { rupeesInWords } from './purchase-order-totals.js';
// Manual voucher form: any number of Dr and Cr lines, each with its own side, Division, Particulars (Account Master
// type-ahead with the balance), optional Quantity and amount; running totals; and no saving until Debit equals Credit.
{
  const form = document.querySelector('#entry-form'), root = form?.querySelector('[data-mvh]');
  if (root && !root.closest('[data-locked]')) {
    let D = { accounts: [], sites: [], lines: [] };
    try { D = JSON.parse(root.querySelector('[data-mvh-data]').textContent); } catch {}
    const box = name => form.elements.namedItem(name);
    const q = selector => root.querySelector(selector);
    const num = v => { const t = String(v ?? '').replace(/,/g, '').trim(); return t === '' ? NaN : +t; };
    const r2 = v => Math.round(v * 100) / 100;
    const fmt = v => (+v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const balTxt = b => b ? fmt(Math.abs(b)) + ' ' + (b > 0 ? 'Dr' : 'Cr') : '0.00';
    const accountOf = name => D.accounts.find(a => a.name.toLowerCase() === String(name ?? '').trim().toLowerCase());
    let id = 0;
    const line = (from = {}) => ({ id: ++id, side: from.side === 'Cr' ? 'Cr' : 'Dr', division: from.division ?? (box('location')?.value ?? ''), account: from.account ?? '',
      quantity: from.quantity === undefined ? '' : String(from.quantity), amount: from.amount ? String(from.amount) : '' });
    let lines = D.lines.length ? D.lines.map(line) : [line({ side: 'Dr' }), line({ side: 'Cr' })];
    const lineOf = el => lines.find(l => l.id == el.closest('tr').dataset.id);
    const sums = () => ({ dr: r2(lines.filter(l => l.side === 'Dr').reduce((a, l) => a + (num(l.amount) || 0), 0)), cr: r2(lines.filter(l => l.side === 'Cr').reduce((a, l) => a + (num(l.amount) || 0), 0)) });

    // A new line's Division follows the Location; a line keeps whatever Division was chosen for it.
    box('location')?.addEventListener('change', () => { for (const l of lines) if (!l.account && !l.amount) l.division = box('location').value; render(); });
    function render() {
      const tb = q('[data-mvh-lines]'), divisions = [...new Set([...D.sites, ...lines.map(l => l.division).filter(Boolean)])];
      tb.innerHTML = lines.map((l, i) => {
        const acc = accountOf(l.account);
        return `<tr data-id="${l.id}"><td class="c">${i + 1}</td>
          <td class="dc"><div class="vch-seg" role="group" aria-label="Line ${i + 1} side"><button type="button" data-side="Dr" class="${l.side === 'Dr' ? 'on' : ''}">Dr</button><button type="button" data-side="Cr" class="${l.side === 'Cr' ? 'on' : ''}">Cr</button></div></td>
          <td class="loc"><select form="mvh-line" class="mvh-div" aria-label="Division, line ${i + 1}"><option value="">—</option>${divisions.map(s => `<option${s === l.division ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></td>
          <td class="acc"><div class="vch-cb"><input form="mvh-line" class="vch-ai" value="${esc(l.account)}" placeholder="Type ledger name or code" autocomplete="off" aria-label="Particulars, line ${i + 1}"><div class="vch-cbl" hidden></div>
            <small class="vch-help">${acc ? esc(acc.code + ' · ' + acc.group) : ''}</small></div></td>
          <td class="n bal">${acc ? balTxt(acc.balance ?? 0) : '—'}</td>
          <td class="amt"><input form="mvh-line" class="mvh-qty" type="number" step="any" min="0" value="${esc(l.quantity)}" placeholder="Optional" aria-label="Quantity, line ${i + 1}"></td>
          <td class="amt"><input form="mvh-line" class="vch-am" data-s="Dr" type="number" step="any" min="0" value="${l.side === 'Dr' ? esc(l.amount) : ''}"${l.side !== 'Dr' ? ' disabled' : ''} aria-label="Debit, line ${i + 1}"></td>
          <td class="amt"><input form="mvh-line" class="vch-am" data-s="Cr" type="number" step="any" min="0" value="${l.side === 'Cr' ? esc(l.amount) : ''}"${l.side !== 'Cr' ? ' disabled' : ''} aria-label="Credit, line ${i + 1}"></td>
          <td class="del">${lines.length <= 2 ? '' : '<button type="button" aria-label="Remove line">×</button>'}</td></tr>`;
      }).join('');
      for (const tr of tb.querySelectorAll('tr')) combo(tr);
      totals();
    }
    function totals() {
      const { dr, cr } = sums();
      q('[data-mvh-dr]').textContent = fmt(dr); q('[data-mvh-cr]').textContent = fmt(cr);
      q('[data-mvh-words]').textContent = dr > 0 ? '(' + rupeesInWords(dr) + ')' : '';
      const d = r2(dr - cr), tag = q('[data-mvh-diff]');
      tag.className = 'vch-diff ' + (d === 0 && dr > 0 ? 'ok' : 'no'); tag.hidden = !(dr || cr);
      tag.textContent = d === 0 ? '✓ Debit = Credit' : 'Not matching · difference ' + fmt(Math.abs(d)) + ' ' + (d > 0 ? 'Dr' : 'Cr');
      const used = lines.filter(l => l.account).length;
      q('[data-mvh-fnote]').innerHTML = `${esc(box('voucherType').value)} · <b>${used}</b> ledger${used === 1 ? '' : 's'} · Dr <b>Rs. ${fmt(dr)}</b> · Cr <b>Rs. ${fmt(cr)}</b>`;
      box('lines').value = JSON.stringify(lines.filter(l => l.account || num(l.amount) || l.quantity !== '').map(l => ({ side: l.side, ...(l.division ? { division: l.division } : {}), account: l.account,
        ...(l.quantity !== '' ? { quantity: num(l.quantity) } : {}), amount: num(l.amount) || 0 })));
      return { dr, cr };
    }

    // Particulars type-ahead: any Account Master ledger, by name or code, with its group and balance.
    function combo(tr) {
      const input = tr.querySelector('.vch-ai'), list = tr.querySelector('.vch-cbl'), l = lineOf(input);
      let shown = [], at = -1;
      const draw = () => { list.hidden = false; list.innerHTML = shown.length ? shown.map((a, i) => `<div class="vch-cbi${i === at ? ' on' : ''}" data-i="${i}"><b>${esc(a.name)}</b><small>${esc(a.code + ' · ' + a.group)}</small><em>${balTxt(a.balance)}</em></div>`).join('') : '<div class="vch-cbe">No match in the Account Master</div>'; list.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); };
      const open = () => { const t = input.value.trim().toUpperCase(); shown = D.accounts.filter(a => !t || (a.code + ' ' + a.name + ' ' + a.group).toUpperCase().includes(t)).slice(0, 60); at = shown.length ? 0 : -1; draw(); };
      const pick = a => { l.account = a ? a.name : ''; list.hidden = true; render(); q(`tr[data-id="${l.id}"] .vch-am:not(:disabled)`)?.focus(); };
      input.addEventListener('focus', () => { input.select(); open(); });
      input.addEventListener('input', () => { l.account = ''; open(); });
      input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; if (!l.account && input.value.trim()) { const m = D.accounts.filter(a => (a.code + ' ' + a.name).toUpperCase().includes(input.value.trim().toUpperCase())); if (m.length === 1) pick(m[0]); } }, 150));
      input.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.hidden) return open(); if (!shown.length) return; at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; draw(); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!list.hidden && shown[at]) pick(shown[at]); }
        else if (e.key === 'Escape') list.hidden = true;
      });
      list.addEventListener('mousedown', e => { const it = e.target.closest('.vch-cbi'); if (!it) return; e.preventDefault(); pick(shown[+it.dataset.i]); });
    }
    // A new line takes the side that brings the totals closer to matching.
    function addLine() {
      const { dr, cr } = sums(), l = line({ side: dr > cr ? 'Cr' : 'Dr' });
      lines.push(l); render(); q(`tr[data-id="${l.id}"] .vch-ai`)?.focus();
    }
    q('[data-mvh-add]').addEventListener('click', addLine);
    const tbody = q('[data-mvh-lines]');
    tbody.addEventListener('click', e => {
      const b = e.target.closest('.vch-seg button');
      if (b) { const l = lineOf(b); if (l.side !== b.dataset.side) { l.side = b.dataset.side; render(); } return; }
      if (e.target.closest('.del button')) { const l = lineOf(e.target); lines = lines.filter(x => x !== l); render(); }
    });
    tbody.addEventListener('change', e => { if (e.target.matches('.mvh-div')) { lineOf(e.target).division = e.target.value; totals(); } });
    tbody.addEventListener('input', e => {
      if (e.target.matches('.vch-am')) { lineOf(e.target).amount = e.target.value; totals(); }
      else if (e.target.matches('.mvh-qty')) { lineOf(e.target).quantity = e.target.value; totals(); }
    });
    tbody.addEventListener('keydown', e => {
      if (!e.target.matches('.vch-am') || e.key !== 'Enter') return;
      e.preventDefault(); e.stopPropagation();
      const l = lineOf(e.target), i = lines.indexOf(l), { dr, cr } = sums(), d = r2(Math.abs(dr - cr));
      // An empty amount takes what balances the voucher.
      if (e.target.value === '' && d > 0.004) { e.target.value = d.toFixed(2); l.amount = e.target.value; totals(); return; }
      const next = lines[i + 1];
      if (next) q(`tr[data-id="${next.id}"] .vch-ai`)?.focus(); else if (d > 0.004) addLine(); else box('narration').focus();
    });
    box('voucherType').addEventListener('change', totals);
    box('attachment').addEventListener('change', () => { const f = box('attachment').files; q('[data-mvh-file]').textContent = f.length ? [...f].map(x => x.name).join(', ') : 'Attach document'; q('.vch-drop').classList.toggle('has', f.length > 0); });

    // Saving checks the voucher. Debit and Credit not equal: a pop-up says so and nothing is saved.
    const message = document.querySelector('#entry-message'), pop = q('[data-mvh-pop]');
    q('[data-mvh-pop-ok]').addEventListener('click', () => pop.close());
    form.addEventListener('click', e => {
      const button = e.target.closest('button[type=submit]');
      if (!button || button.value !== 'Submit') return;
      const { dr, cr } = totals();
      if (Math.abs(dr - cr) > 0.004 || !(dr > 0)) {
        e.preventDefault(); e.stopImmediatePropagation();
        q('[data-mvh-pop-text]').textContent = 'Debit total Rs. ' + fmt(dr) + ' and Credit total Rs. ' + fmt(cr) + (dr || cr ? ' differ by Rs. ' + fmt(Math.abs(r2(dr - cr))) : '') + '. Make them equal, then save.';
        pop.showModal(); return;
      }
      const found = [], need = (el, text) => { if (!String(el?.value ?? '').trim()) found.push(text); };
      need(box('location'), 'Select the Location.'); need(box('day'), 'Select the Voucher Date.');
      const used = lines.filter(l => l.account || num(l.amount));
      used.forEach((l, i) => { if (!l.account) found.push('Line ' + (i + 1) + ': select the Particulars.'); else if (!accountOf(l.account)) found.push('Line ' + (i + 1) + ': ' + l.account + ' is not in the Account Master.'); if (!(num(l.amount) > 0)) found.push('Line ' + (i + 1) + ': enter the ' + l.side + ' amount.'); });
      if (!used.some(l => l.side === 'Dr') || !used.some(l => l.side === 'Cr')) found.push('Enter at least one Dr and one Cr line.');
      need(box('narration'), 'Enter the Common Narration.');
      if (!found.length) return;
      e.preventDefault(); e.stopImmediatePropagation();
      message.dataset.error = 'true'; message.textContent = 'Not saved: ' + found.join(' ');
    }, true);

    render();
  }
}

// The narration box grows to show its whole text.
{
  const grow = box => { box.style.height = 'auto'; box.style.height = box.scrollHeight + 2 + 'px'; };
  document.addEventListener('input', event => { if (event.target.matches?.('[data-mvh] textarea.vch-narration')) grow(event.target); });
}
