import { rupeesInWords } from './purchase-order-totals.js';
// Voucher form: Dr/Cr account lines with type-ahead accounts, the bank line kept in step for Payment and Receipt,
// Auto Ref filling row 1 from a passed bill, PO or GRN, running totals and the balance check before saving.
{
  const form = document.querySelector('#entry-form'), root = form?.querySelector('[data-vch]');
  if (root && !root.closest('[data-locked]')) {
    let D = { accounts: [], banks: [], refs: [], lines: [] };
    try { D = JSON.parse(root.querySelector('[data-vch-data]').textContent); } catch {}
    const box = name => form.elements.namedItem(name);
    const q = selector => root.querySelector(selector);
    const num = v => { const t = String(v ?? '').replace(/,/g, '').trim(); return t === '' ? NaN : +t; };
    const r2 = v => Math.round(v * 100) / 100;
    const fmt = v => (+v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const balTxt = b => b ? fmt(Math.abs(b)) + ' ' + (b > 0 ? 'Dr' : 'Cr') : '0.00';
    const dmy = s => s ? s.split('-').reverse().join('-') : '—';
    const accountOf = name => D.accounts.find(a => a.name.toLowerCase() === String(name ?? '').toLowerCase());
    let id = 0;
    const line = (from = {}) => ({ id: ++id, account: from.account ?? '', amount: from.amount ? String(from.amount) : '', bank: !!from.bank });
    let side = D.lines[0]?.side ?? 'Dr';
    let lines = D.lines.length ? D.lines.map(line) : [line(), line()];
    const type = () => box('voucherType').value;
    const banked = () => ['Payment', 'Receipt'].includes(type());
    const sideOf = l => lines.indexOf(l) === 0 ? side : side === 'Dr' ? 'Cr' : 'Dr';

    function setType() {
      if (type() === 'Payment') side = 'Dr'; else if (type() === 'Receipt') side = 'Cr';
      for (const f of root.querySelectorAll('.vch-pay')) f.hidden = !banked();
      syncBank();
    }
    function modeLabel() {
      const m = box('mode').value;
      q('[data-vch-ch-label]').textContent = m === 'Cheque' ? 'Cheque No.' : m === 'DD' ? 'DD No.' : m === 'Cash' ? 'Reference No.' : m ? 'UTR No.' : 'Cheque / DD / UTR No.';
    }
    // The bank line is the last line; it takes whatever balances row 1 and follows the Bank box.
    function syncBank() {
      const bank = box('bank').value.trim(), held = lines.find(l => l.bank);
      if (!banked() || !bank) { if (held) lines = lines.filter(l => l !== held); if (lines.length < 2) lines.push(line()); render(); return; }
      const target = held ?? line({ bank: true });
      target.account = bank; target.bank = true;
      lines = [...lines.filter(l => l !== target && (l.account || l.amount || lines.indexOf(l) === 0)), target];
      if (lines.length < 2) lines.splice(1, 0, line());
      render();
    }
    const diff = () => r2((num(lines[0].amount) || 0) - lines.slice(1).filter(l => !l.bank).reduce((s, l) => s + (num(l.amount) || 0), 0));

    // Every line shows the voucher's Location, and follows it when the Location changes.
    box('location')?.addEventListener('change', () => root.querySelectorAll('[data-vch-loc]').forEach(cell => { cell.textContent = box('location').value; }));
    function render() {
      const tb = q('[data-vch-lines]'), fixed = banked();
      tb.innerHTML = lines.map((l, i) => {
        const dc = sideOf(l), acc = accountOf(l.account), bal = l.bank ? (D.banks.find(b => b.name === l.account)?.balance ?? 0) : acc?.balance;
        const sideCell = i === 0 ? `<div class="vch-seg" role="group" aria-label="Row 1 side"><button type="button" data-side="Dr" class="${dc === 'Dr' ? 'on' : ''}"${fixed ? ' disabled' : ''}>Dr</button><button type="button" data-side="Cr" class="${dc === 'Cr' ? 'on' : ''}"${fixed ? ' disabled' : ''}>Cr</button></div>` : `<span class="vch-dctag">${dc}</span>`;
        return `<tr data-id="${l.id}"><td class="c">${i + 1}</td><td class="dc">${sideCell}</td><td class="loc"${l.location ? '' : ' data-vch-loc'}>${esc(l.location || (box('location')?.value ?? ''))}</td>
          <td class="acc"><div class="vch-cb"><input form="vch-line" class="vch-ai" value="${esc(l.account)}" placeholder="Type account head name or code" autocomplete="off"${l.bank ? ' disabled' : ''} aria-label="Account head, line ${i + 1}"><div class="vch-cbl" hidden></div>
            <small class="vch-help">${l.bank ? 'Bank line · fills automatically' : acc ? esc(acc.code + ' · ' + acc.group) : ''}</small></div></td>
          <td class="n bal">${l.account ? balTxt(bal ?? 0) : '—'}</td>
          <td class="amt"><input form="vch-line" class="vch-am" data-s="Dr" type="number" step="any" min="0" value="${dc === 'Dr' ? esc(l.amount) : ''}"${dc !== 'Dr' || l.bank ? ' disabled' : ''} aria-label="Debit, line ${i + 1}"></td>
          <td class="amt"><input form="vch-line" class="vch-am" data-s="Cr" type="number" step="any" min="0" value="${dc === 'Cr' ? esc(l.amount) : ''}"${dc !== 'Cr' || l.bank ? ' disabled' : ''} aria-label="Credit, line ${i + 1}"></td>
          <td class="del">${l.bank || i === 0 || lines.length <= 2 ? '' : '<button type="button" aria-label="Remove line">×</button>'}</td></tr>`;
      }).join('');
      for (const tr of tb.querySelectorAll('tr')) combo(tr);
      totals();
    }
    function totals() {
      const bank = lines.find(l => l.bank);
      if (bank) { const d = diff(); bank.amount = d > 0 ? d.toFixed(2) : ''; const input = q(`tr[data-id="${bank.id}"] .vch-am[data-s="${sideOf(bank)}"]`); if (input) input.value = bank.amount; }
      const dr = r2(lines.filter(l => sideOf(l) === 'Dr').reduce((a, l) => a + (num(l.amount) || 0), 0)), cr = r2(lines.filter(l => sideOf(l) === 'Cr').reduce((a, l) => a + (num(l.amount) || 0), 0));
      q('[data-vch-dr]').textContent = fmt(dr); q('[data-vch-cr]').textContent = fmt(cr);
      const words = q('[data-vch-words]'); if (words) words.textContent = dr > 0 ? '(' + rupeesInWords(dr) + ')' : '';
      const d = r2(dr - cr), tag = q('[data-vch-diff]');
      tag.className = 'vch-diff ' + (d === 0 && dr > 0 ? 'ok' : 'no'); tag.hidden = !(dr || cr);
      tag.textContent = d === 0 ? '✓ Balanced' : 'Difference ' + fmt(Math.abs(d)) + ' ' + (d > 0 ? 'Dr' : 'Cr');
      const used = lines.filter(l => l.account).length;
      q('[data-vch-fnote]').innerHTML = `${esc(type())} · <b>${used}</b> account${used === 1 ? '' : 's'} · Total <b>Rs. ${fmt(dr)}</b>`;
      box('lines').value = JSON.stringify(lines.filter(l => l.account || num(l.amount)).map(l => ({ side: sideOf(l), account: l.account, amount: num(l.amount) || 0, ...(l.bank ? { bank: 'true' } : {}), ...(l.location ? { location: l.location } : {}) })));
      return { dr, cr };
    }
    const lineOf = el => lines.find(l => l.id == el.closest('tr').dataset.id);

    // Account type-ahead on each line: name or code, with the group and balance.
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
    function addLine() {
      const bank = lines.find(l => l.bank), l = line();
      lines.splice(bank ? lines.indexOf(bank) : lines.length, 0, l); render(); q(`tr[data-id="${l.id}"] .vch-ai`)?.focus();
    }
    q('[data-vch-add]').addEventListener('click', addLine);
    q('[data-vch-lines]').addEventListener('click', e => {
      const b = e.target.closest('.vch-seg button');
      if (b && !b.disabled) { side = b.dataset.side; render(); return; }
      if (e.target.closest('.del button')) { const l = lineOf(e.target); lines = lines.filter(x => x !== l); render(); }
    });
    q('[data-vch-lines]').addEventListener('input', e => { if (e.target.matches('.vch-am')) { lineOf(e.target).amount = e.target.value; totals(); } });
    q('[data-vch-lines]').addEventListener('keydown', e => {
      if (!e.target.matches('.vch-am') || e.key !== 'Enter') return;
      e.preventDefault(); e.stopPropagation();
      const l = lineOf(e.target), i = lines.indexOf(l);
      if (e.target.value === '' && i > 0) { const d = diff(); if (Math.abs(d) > 0.004) { e.target.value = Math.abs(d).toFixed(2); l.amount = e.target.value; totals(); return; } }
      const next = lines.slice(i + 1).find(x => !x.bank);
      if (next) q(`tr[data-id="${next.id}"] .vch-ai`)?.focus(); else if (Math.abs(diff()) > 0.004 && !lines.some(x => x.bank)) addLine(); else box('narration').focus();
    });

    // Auto Ref: a passed bill, PO or GRN fills row 1 with its party and amount, and the narration.
    (() => {
      const input = q('[data-vch-ref-search]'), list = q('[data-vch-ref-list]');
      let shown = [], at = -1;
      const draw = () => { list.hidden = false; list.innerHTML = shown.length ? shown.map((d, i) => `<div class="vch-cbi${i === at ? ' on' : ''}" data-i="${i}"><b>${esc(d.no)}</b><small>${esc(d.kind + ' · ' + d.party + ' · ' + dmy(d.day))}</small><em>${fmt(d.amount)}</em></div>`).join('') : '<div class="vch-cbe">No passed bill, PO or GRN found</div>'; };
      const open = () => { const t = input.value.trim().toUpperCase(); shown = D.refs.filter(d => !t || (d.no + ' ' + d.kind + ' ' + d.bill + ' ' + d.party).toUpperCase().includes(t)).slice(0, 60); at = shown.length ? 0 : -1; draw(); };
      const pick = d => {
        input.value = d ? d.no : ''; box('autoRef').value = d ? d.no : ''; list.hidden = true;
        const help = input.closest('.vch-field').querySelector('.vch-help');
        help.innerHTML = d ? `<b>${esc(d.kind)}</b> · ${esc(d.party)}${d.bill ? ' · Bill ' + esc(d.bill) : ''}` : '&nbsp;';
        if (!d) return;
        const party = accountOf(d.party);
        lines[0].account = party ? party.name : d.party; lines[0].amount = String(d.amount);
        const nar = box('narration');
        if (!nar.value.trim() || nar.dataset.auto) { nar.value = `${type()} against ${d.kind} ${d.no}${d.bill ? ' · Bill ' + d.bill : ''}`; nar.dataset.auto = '1'; }
        render();
      };
      input.addEventListener('focus', () => { input.select(); open(); });
      input.addEventListener('input', () => { box('autoRef').value = ''; open(); });
      input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; if (!box('autoRef').value) input.value = ''; }, 150));
      input.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.hidden) return open(); if (!shown.length) return; at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; draw(); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!list.hidden && shown[at] && input.value.trim()) pick(shown[at]); list.hidden = true; (banked() ? box('mode') : q('.vch-ai')).focus(); }
        else if (e.key === 'Escape') list.hidden = true;
      });
      list.addEventListener('mousedown', e => { const it = e.target.closest('.vch-cbi'); if (!it) return; e.preventDefault(); pick(shown[+it.dataset.i]); });
    })();
    box('narration').addEventListener('input', () => delete box('narration').dataset.auto);
    box('voucherType').addEventListener('change', setType);
    box('mode').addEventListener('change', modeLabel);
    box('bank').addEventListener('change', syncBank);
    box('bank').addEventListener('input', () => { const held = lines.find(l => l.bank); if (held && box('bank').value.trim()) { held.account = box('bank').value.trim(); totals(); } });
    box('attachment').addEventListener('change', () => { const f = box('attachment').files; q('[data-vch-file]').textContent = f.length ? [...f].map(x => x.name).join(', ') : 'Attach document'; q('.vch-drop').classList.toggle('has', f.length > 0); });

    // Saving checks the voucher and says what to fix.
    const message = document.querySelector('#entry-message');
    form.addEventListener('click', e => {
      const button = e.target.closest('button[type=submit]');
      if (!button || button.value !== 'Submit') return;
      const found = [], need = (el, text) => { if (!String(el?.value ?? '').trim()) found.push(text); };
      need(box('location'), 'Select the location.'); need(box('day'), 'Select the voucher date.');
      if (banked()) { need(box('mode'), 'Select the mode.'); need(box('bank'), 'Select the bank.'); }
      const used = lines.filter(l => l.account || num(l.amount));
      used.forEach((l, i) => { if (!l.account) found.push('Line ' + (i + 1) + ': select the account head.'); else if (!l.bank && !accountOf(l.account)) found.push('Line ' + (i + 1) + ': ' + l.account + ' is not in the Account Master.'); if (!(num(l.amount) > 0)) found.push('Line ' + (i + 1) + ': enter the amount.'); });
      if (used.length < 2) found.push('Enter at least one Dr and one Cr line.');
      const { dr, cr } = totals();
      if (Math.abs(dr - cr) > 0.004) found.push('Debit and Credit totals must match.');
      need(box('narration'), 'Enter the narration.');
      if (!found.length) return;
      e.preventDefault(); e.stopImmediatePropagation();
      message.dataset.error = 'true'; message.textContent = 'Not saved: ' + found.join(' ');
    }, true);

    setType(); modeLabel();
  }
}

// The narration box grows to show its whole text, whether typed or filled from a reference.
{
  const grow = box => { box.style.height = 'auto'; box.style.height = box.scrollHeight + 2 + 'px'; };
  const watch = () => document.querySelectorAll('textarea.vch-narration').forEach(box => { if (box.dataset.seen !== box.value) { box.dataset.seen = box.value; grow(box); } });
  document.addEventListener('input', event => { if (event.target.matches?.('textarea.vch-narration')) grow(event.target); });
  setInterval(watch, 400); watch();
}
