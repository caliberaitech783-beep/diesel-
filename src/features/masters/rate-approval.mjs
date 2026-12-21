// Rate Master approval: a saved rate waits for an OTP from anyone on the Rate approver list. Until then the purchase
// orders keep using the rate as it was last approved (or no rate, for a new one). The person who saved it types the OTP.
import express from 'express';

const slug = 'diesel-rate-master';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
export const rateApprovalPath = id => '/rate-approval/' + encodeURIComponent(id);
// What the approval engine is sent: the rate as a document.
export const rateDoc = (record, actor) => ({ id: record.id, rev: record.revision, number: record.code || 'Rate ' + String(record.id).slice(0, 8), site: '',
  maker: actor?.id ?? record.editedBy ?? '', createdBy: actor?.name ?? actor?.id ?? '', day: String(record.updatedAt ?? '').slice(0, 10), data: record.values ?? {} });

// The approval a freshly saved rate waits for, with the values to use meanwhile: those last approved.
export function waitingApproval(saved) {
  const before = saved.previousApproval;
  const fallback = before && before.status !== 'approved' ? before.fallback ?? null
    : saved.revision > 1 ? (saved.changes ?? []).findLast(change => change.revision < saved.revision)?.snapshot?.values ?? null : null;
  return { status: 'waiting', at: new Date().toISOString(), fallback };
}
// The rates the forms may use: an approved one as it is; one still waiting, or declined, as it was last approved.
export function effectiveRates(records) {
  return records.flatMap(record => {
    const approval = record.rateApproval;
    if (!approval || approval.status === 'approved') return [record];
    return approval.fallback ? [{ ...record, values: approval.fallback, waitingValues: record.values }] : [];
  });
}

export function registerRateApproval(app, { engine, store, getProfile, startSignIn }) {
  const actorOf = profile => ({ id: String(profile?.login ?? '').trim().toLowerCase(), name: profile?.name ?? profile?.login ?? '' });
  // Decisions taken on Telegram or the approvals page are carried onto the rate the next time rates are read.
  async function carry(records) {
    for (const record of records) {
      if (record.rateApproval?.status !== 'waiting' || !engine) continue;
      const decision = engine.waiting(record.id);
      if (!decision || decision.status === 'pending') continue;
      const approval = decision.status === 'approved' ? { status: 'approved', by: decision.decided_by ?? '', at: new Date().toISOString() }
        : { ...record.rateApproval, status: 'declined', by: decision.decided_by ?? '', reason: decision.reason ?? '' };
      try { await store.setApproval({ id: 'system' }, slug, record.id, approval); record.rateApproval = approval; } catch { /* Read again next time. */ }
    }
    return records;
  }
  async function saved(actor, record) {
    if (!engine?.active?.()) return;
    const approval = waitingApproval(record);
    const marked = await store.setApproval(actor, slug, record.id, approval);
    await engine.requested(rateDoc(marked, actor), []);
  }
  const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
    <link rel="stylesheet" href="/entries/assets/entries.css"></head><body><main style="max-width:640px;margin:32px auto;padding:0 16px">${body}</main></body></html>`;
  app.get('/rate-approval/:id', async (req, res) => {
    const profile = await getProfile(req);
    if (!profile) return startSignIn(res, req.originalUrl);
    let record;
    try { record = await store.get(actorOf(profile), slug, req.params.id); } catch { return res.status(404).send(page('Rate not found', '<h1>Rate not found</h1>')); }
    await carry([record]);
    const status = record.rateApproval?.status ?? 'approved', view = engine?.otpView?.(record.id);
    const people = view?.approvers ?? [];
    const form = status === 'waiting' && view?.status === 'pending' ? `<form method="post" action="${esc(rateApprovalPath(record.id))}/confirm">
      <p>Type the OTP the approver gave you. One approver's OTP approves the rate.</p>
      ${people.map(person => `<label style="display:block;margin:10px 0"><span>${esc(person.name)}${person.done ? ' · done' : ''}</span>
        <input name="otp_${esc(person.key)}" inputmode="numeric" maxlength="6" pattern="\\d{6}" style="display:block;width:100%;height:38px"${person.done || person.locked ? ' disabled' : ''}></label>`).join('')}
      <button type="submit" class="smd-btn smd-primary">Approve with OTP</button> <button type="submit" formaction="${esc(rateApprovalPath(record.id))}/resend" class="smd-btn">Resend OTP</button></form>` : '';
    const words = { waiting: 'Waiting for approval. Purchase orders keep the rate approved before this change until it is approved.', approved: 'Approved' + (record.rateApproval?.by ? ' by ' + record.rateApproval.by : '') + '.',
      declined: 'Declined' + (record.rateApproval?.by ? ' by ' + record.rateApproval.by : '') + (record.rateApproval?.reason ? ': ' + record.rateApproval.reason : '') + '. Correct the rate and save it again.' };
    res.send(page('Rate approval', `<p><a href="/?master=${slug}">← Rate Master</a></p><h1>Rate approval · ${esc(record.code || '')}</h1>
      <p>${esc(record.values?.Supplier ?? '')} · ${esc(record.values?.Depot ?? '')} · ${esc(record.values?.Location ?? '')} · from ${esc(record.values?.['Effective from'] ?? '')}</p>
      <p><b>${esc(words[status] ?? '')}</b></p>${req.query.message ? `<p>${esc(req.query.message)}</p>` : ''}${form}`));
  });
  const form = express.urlencoded({ extended: false, limit: '4kb' });
  for (const step of ['confirm', 'resend']) app.post('/rate-approval/:id/' + step, form, async (req, res) => {
    const profile = await getProfile(req);
    if (!profile) return res.sendStatus(401);
    const actor = actorOf(profile), back = message => res.redirect(303, rateApprovalPath(req.params.id) + '?message=' + encodeURIComponent(message));
    try {
      const record = await store.get(actor, slug, req.params.id);
      if (record.rateApproval?.status !== 'waiting') return back('This rate is not waiting for approval.');
      if (record.editedBy && record.editedBy !== actor.id) return back('Only the person who saved this rate types its OTP. Approvers approve it from Rate approvals.');
      if (step === 'resend') { const sent = await engine.resend(rateDoc(record, actor), []); return back('New OTPs sent' + (sent ? ' to ' + sent + ' approver(s)' : '') + '. The earlier ones no longer work.'); }
      const codes = Object.fromEntries(Object.entries(req.body ?? {}).filter(([key]) => key.startsWith('otp_')).map(([key, value]) => [key.slice(4), value]));
      const outcome = await engine.confirm(record.id, record.revision, codes);
      if (outcome.approved) { await carry([record]); return back('Approved. Purchase orders now use this rate.'); }
      back(outcome.problems.length ? outcome.problems.join(' ') : 'OTP accepted. Still waiting for: ' + outcome.waiting.join(', ') + '.');
    } catch (error) { back(error.message || 'The OTP could not be checked. Try again.'); }
  });
  return { saved, carry };
}
