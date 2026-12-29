// Who releases a payment once its advice is approved. Treasury approval: any one of the treasury approvers. Payment: the
// person who enters the UTR, date, mode and bank. A Diesel administrator may do either. They work for every site and
// location, and nobody does two steps of the same advice.
import { formatIndentNumber } from '../entries/indent-details.mjs';
import { ownPayment } from '../entries/approval-roles.mjs';

export const treasuryApprovers = { vinodjaiswal: 'Vinod Jaiswal', himanshudomkundwar: 'Himanshu Domkundwar' };
export const paymentReleasers = { surajmoon: 'Suraj Moon' };
export const waitingPath = '/entries/payment-advice/waiting';
const key = value => String(value ?? '').trim().toLowerCase();
const listed = (people, login) => Object.hasOwn(people, key(login));
const either = people => Object.values(people).join(' or ');

// The step an approved, unpaid advice waits on.
export const treasuryStep = doc => doc?.type !== 'E3' ? null : doc.status === 'Awaiting Treasury' ? 'approve' : doc.status === 'Awaiting payment' ? 'pay' : null;
// These people work on payment advices alone: their bell and first page show nothing else.
export const treasuryListed = person => listed(treasuryApprovers, person?.login) || listed(paymentReleasers, person?.login);
export const treasuryOnly = actor => actor?.admin !== true && treasuryListed(actor);
export const treasuryPerson = actor => Boolean(key(actor?.login)) && (actor.admin === true || treasuryOnly(actor));
export const waitsFor = step => either(step === 'approve' ? treasuryApprovers : paymentReleasers);

// Why this person may not do the step the advice waits on, or '' when they may.
export function treasuryRefusal(doc, actor) {
  const step = treasuryStep(doc), login = key(actor?.login), r = doc?.result ?? {};
  if (!step) return 'This payment advice is not waiting for Treasury. Refresh the page to see where it stands.';
  if (!login || !(actor.admin === true || listed(step === 'approve' ? treasuryApprovers : paymentReleasers, login)))
    return step === 'approve' ? 'Only ' + waitsFor(step) + ', or a Diesel administrator, gives the Treasury approval.' : 'Only ' + waitsFor(step) + ', or a Diesel administrator, enters the payment details.';
  const next = ' Another person has to do this step.';
  if (ownPayment(doc, actor)) return 'You made this payment advice.' + next;
  const name = key(actor.person?.name ?? actor.requestedBy), approver = key(r.paymentApprovedBy).replace(/\s*\(.*\)$/, '');
  if (key(r.paymentApprovedLogin) === login || (!r.paymentApprovedLogin && name && approver === name)) return 'You approved this payment advice.' + next;
  if (step === 'pay' && key(r.treasuryApprovedLogin) === login) return 'You gave its Treasury approval.' + next;
  return '';
}
export const treasuryWaiting = (docs, actor) => treasuryPerson(actor) ? docs.filter(doc => treasuryStep(doc) && !treasuryRefusal(doc, actor))
  .sort((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.created).localeCompare(String(b.created))) : [];

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const money = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// The advices waiting for this person, of every site, oldest first.
// The whole Payment advice section, for the people who view it: every advice, what is still to be paid, the vouchers
// and the report.
export const treasuryLinks = `<nav class="entry-tabs" aria-label="Payment advice section"><a href="${waitingPath}" aria-current="page">Waiting for you</a><a href="/entries/type/E3">All payment advices</a>
  <a href="/entries/payment-advice/to-pay">Advance POs &amp; bills to pay</a><a href="/entries/type/E21">Vouchers</a><a href="/entries/payment-advice-report">Payment Advice Report</a></nav>`;
export function treasuryPage(docs) {
  const total = docs.reduce((sum, doc) => sum + (Number(doc.result?.net) || 0), 0);
  if (!docs.length) return treasuryLinks + '<p class="empty">No payment advice is waiting for you.</p>';
  return `${treasuryLinks}<p class="inbox-count">${docs.length} waiting for you · ₹ ${money(total)}</p>
  <div class="scroll" role="region" aria-label="Payment advices waiting for you" tabindex="0"><table class="register-table"><thead><tr><th>Payment advice</th><th>Date</th><th>Location</th><th>Party</th><th class="number">Net amount (₹)</th><th>Made by</th><th>Approved by</th><th>Your step</th></tr></thead><tbody>${docs.map(doc => {
    const r = doc.result ?? {}, d = doc.data ?? {};
    return `<tr><td class="doc-number"><a class="record-link" href="/entries/record/${esc(doc.id)}">${esc(formatIndentNumber(doc.number || ''))}</a></td><td>${esc(String(doc.day ?? '').split('-').reverse().join('-'))}</td><td>${esc(d.location ?? doc.site)}</td><td>${esc(r.supplier ?? d.party ?? '')}</td><td class="number">${money(r.net)}</td><td>${esc(doc.createdBy ?? '—')}</td><td>${esc([r.paymentApprovedBy, r.treasuryApprovedBy].filter(Boolean).join(', ') || '—')}</td><td>${treasuryStep(doc) === 'approve' ? 'Treasury approval' : 'Enter UTR and payment date'}</td></tr>`; }).join('')}</tbody></table></div>`;
}
