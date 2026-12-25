// Pending for Posting: filters, ticking, posting the ticked entries, and Edit.
const root = document.getElementById('fp'), lines = [...root.querySelectorAll('tbody tr[data-id]')], actor = document.body.dataset.actor;
const q = name => root.querySelector('[data-fp-' + name + ']'), message = q('message'), fmt = value => value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const picks = () => lines.filter(line => line.querySelector('[data-fp-pick]')?.checked), litres = list => fmt(list.reduce((sum, line) => sum + Number(line.dataset.litres), 0));
function summary() {
  if (!lines.length) return;
  const shown = lines.filter(line => !line.hidden), picked = picks(), all = q('all'), post = q('post');
  q('sum').textContent = shown.length + ' waiting · ' + litres(shown) + ' L' + (picked.length ? ' · ' + picked.length + ' selected · ' + litres(picked) + ' L' : '');
  if (all) { all.checked = shown.length > 0 && picked.length === shown.length; all.indeterminate = picked.length > 0 && !all.checked; }
  if (post) { post.disabled = !picked.length; post.textContent = picked.length ? 'Post selected (' + picked.length + ')' : 'Post selected'; }
}
function filter() {
  const words = (q('search')?.value ?? '').toLowerCase().split(/\s+/).filter(Boolean), chosen = [...root.querySelectorAll('[data-fp-filter]')].filter(box => box.value);
  for (const line of lines) { const text = line.textContent.toLowerCase();
    line.hidden = !chosen.every(box => line.dataset[box.dataset.fpFilter] === box.value) || !words.every(word => text.includes(word));
    // Only an entry that can be seen is posted.
    if (line.hidden) { const pick = line.querySelector('[data-fp-pick]'); if (pick) pick.checked = false; } }
  summary();
}
async function send(url, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ actor, ...body }) });
  if (response.status === 401) throw Error('You are signed out. Sign in to Pulse again, then try again.');
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || 'Diesel could not do this just now. Try again in a moment.');
  return data;
}
root.addEventListener('change', event => { if (event.target.matches('[data-fp-filter]')) filter(); else if (event.target.matches('[data-fp-all]')) { for (const line of lines) if (!line.hidden) line.querySelector('[data-fp-pick]').checked = event.target.checked; summary(); } else if (event.target.matches('[data-fp-pick]')) summary(); });
q('search')?.addEventListener('input', filter);
q('ok')?.addEventListener('click', () => { for (const line of lines) line.querySelector('[data-fp-pick]').checked = !line.hidden && !('check' in line.dataset); summary(); });
q('post')?.addEventListener('click', async () => {
  const chosen = picks(), post = q('post');
  if (!chosen.length || (globalThis.confirmSave ? !(await globalThis.confirmSave('Post ' + chosen.length + ' entr' + (chosen.length === 1 ? 'y' : 'ies') + ' · ' + litres(chosen) + ' L?')) : !confirm('Post the selected entries?'))) return;
  post.disabled = true; let done = 0; const kept = [];
  try {
    for (let at = 0; at < chosen.length; at += 50) {
      message.textContent = 'Posting ' + Math.min(at + 50, chosen.length) + ' of ' + chosen.length + '…';
      const answer = await send('/entries/fuel-issue/post', { items: chosen.slice(at, at + 50).map(line => ({ id: line.dataset.id, rev: Number(line.dataset.rev) })) });
      done += answer.posted.length; kept.push(...answer.kept);
      for (const id of answer.posted) { const line = lines.find(row => row.dataset.id === id); lines.splice(lines.indexOf(line), 1); line.remove(); }
    }
  } catch (error) { kept.push({ reason: error.message }); }
  message.textContent = done + ' posted.' + (kept.length ? ' ' + kept.length + ' not posted: ' + kept.map(row => (row.number ? row.number + ' – ' : '') + row.reason).join(' | ') : '');
  const count = root.querySelector('.fp-tabs b'); if (count) count.textContent = lines.length;
  summary();
});
root.addEventListener('click', async event => { const button = event.target.closest('[data-fp-edit]'); if (!button) return;
  button.disabled = true;
  try { location.assign((await send('/entries/record/' + button.closest('tr').dataset.id + '/edit', {})).url); } catch (error) { message.textContent = error.message; button.disabled = false; message.scrollIntoView({ block: 'center' }); } });
