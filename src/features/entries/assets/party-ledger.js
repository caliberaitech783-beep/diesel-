// The Ledger balance window on a payment advice: opens beside the form for the chosen party and shows its opening (from
// the Account Master), total debit and credit, current balance and latest entries from Diesel vouchers.
const button = document.querySelector('[data-ledger-open]');
if (button) {
  const panel = document.createElement('aside');
  panel.id = 'party-ledger'; panel.className = 'party-ledger'; panel.hidden = true; panel.setAttribute('aria-label', 'Ledger balance');
  document.body.append(panel);
  const money = value => '₹ ' + Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dmy = value => value ? String(value).slice(0, 10).split('-').reverse().join('-') : '';
  const node = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text !== undefined) el.textContent = text; return el; };
  const partyNow = () => document.querySelector('[data-payment-party]')?.value || button.dataset.ledgerParty || '';
  const close = () => { panel.hidden = true; document.body.classList.remove('ledger-on'); button.setAttribute('aria-expanded', 'false'); button.focus(); };
  const figure = (label, value, cls = '') => { const box = node('div', 'pl-fig ' + cls); box.append(node('span', '', label), node('b', '', value)); return box; };
  function render(data, party) {
    panel.replaceChildren();
    const head = node('div', 'pl-head'), title = node('div');
    title.append(node('h2', '', 'Ledger balance'), node('p', 'pl-party', party + (data?.code ? ' · A/C ' + data.code : '')));
    const shut = node('button', 'pl-x', '×'); shut.type = 'button'; shut.title = 'Close (Esc)'; shut.setAttribute('aria-label', 'Close'); shut.onclick = close;
    head.append(title, shut); panel.append(head);
    if (!data) return;
    const fy = dmy(data.opening?.asOn || data.financialYear);
    const note = node('p', 'pl-note' + (data.opening ? '' : ' warn'), data.opening
      ? 'Opening is the balance on ' + fy + ' (first day of the financial year) · entries from Diesel vouchers.'
      : 'No opening balance in the Account Master for this party; the balance shown is Diesel entries only.');
    const grid = node('div', 'pl-grid');
    grid.append(figure('Opening · ' + fy, data.opening ? money(data.opening.amount) + ' ' + data.opening.side : '—'), figure('Total debit', money(data.debit)),
      figure('Total credit', money(data.credit)), figure('Current balance', money(data.balance.amount) + ' ' + data.balance.side, 'now'));
    const table = node('table', 'pl-table'), body = node('tbody');
    const headRow = node('tr'); for (const label of ['Date', 'Voucher', 'Dr', 'Cr', 'Balance']) headRow.append(node('th', '', label));
    const thead = node('thead'); thead.append(headRow); table.append(thead, body);
    const rows = data.entries ?? [];
    let shown = 8;
    const fill = () => {
      body.replaceChildren();
      if (!rows.length) { const row = node('tr'); const cell = node('td', 'pl-empty', 'No Diesel entries for this party yet'); cell.colSpan = 5; row.append(cell); body.append(row); }
      for (const entry of rows.slice(0, shown)) {
        const row = node('tr'), voucher = node('td'), link = node('a', '', (entry.kind ? entry.kind + ' · ' : '') + entry.number);
        link.href = '/entries/record/' + encodeURIComponent(entry.id); voucher.append(link);
        row.append(node('td', '', dmy(entry.day)), voucher, node('td', 'num', entry.dr ? money(entry.dr).slice(2) : '—'), node('td', 'num', entry.cr ? money(entry.cr).slice(2) : '—'),
          node('td', 'num bal', money(entry.balance?.amount).slice(2) + ' ' + (entry.balance?.side ?? '')));
        body.append(row);
      }
      // The ledger reads newest first, so the opening sits at the bottom, as the row the running balance starts from.
      const start = node('tr', 'pl-open'), label = node('td', '', 'Opening balance · ' + fy); label.colSpan = 4;
      start.append(label, node('td', 'num bal', data.opening ? money(data.opening.amount).slice(2) + ' ' + data.opening.side : '0.00'));
      body.append(start);
      more.hidden = rows.length <= shown;
    };
    const foot = node('div', 'pl-foot'), count = node('span', '', rows.length + ' entr' + (rows.length === 1 ? 'y' : 'ies') + ' · Diesel vouchers');
    const more = node('button', '', 'See all entries'); more.type = 'button'; more.onclick = () => { shown = rows.length; fill(); };
    foot.append(count, more);
    panel.append(note, grid, table, foot);
    fill();
  }
  async function open() {
    const party = partyNow();
    panel.hidden = false; document.body.classList.add('ledger-on'); button.setAttribute('aria-expanded', 'true');
    if (!party) { render(null, 'Choose the party first'); return; }
    render(null, party); panel.append(node('p', 'pl-note', 'Loading the ledger…'));
    try {
      const response = await fetch('/entries/party-ledger?party=' + encodeURIComponent(party), { headers: { Accept: 'application/json' } });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'The ledger could not be loaded.');
      render(data, party);
    } catch (problem) { render(null, party); panel.append(node('p', 'pl-note warn', problem.message)); }
  }
  button.addEventListener('click', () => panel.hidden ? open() : close());
  document.querySelector('[data-payment-party]')?.addEventListener('change', () => { if (!panel.hidden) open(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden) close(); });
}
