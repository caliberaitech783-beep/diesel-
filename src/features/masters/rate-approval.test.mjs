import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveRates, waitingApproval, rateDoc } from './rate-approval.mjs';
import { rateKind } from '../indent-approval/approval-kinds.mjs';

test('a rate waiting for approval or declined is used as last approved; a new one is not used until approved', () => {
  const approved = { id: 'a', revision: 1, values: { Supplier: 'NAYARA', 'Landed Rate (₹/Ltr)': '109.5' } };
  const edited = { id: 'b', revision: 2, values: { 'Landed Rate (₹/Ltr)': '111' }, changes: [{ revision: 1, snapshot: { values: { 'Landed Rate (₹/Ltr)': '109.5' } } }, { revision: 2, snapshot: { values: { 'Landed Rate (₹/Ltr)': '111' } } }] };
  const waiting = { ...edited, rateApproval: waitingApproval(edited) };
  assert.deepEqual(waiting.rateApproval.fallback, { 'Landed Rate (₹/Ltr)': '109.5' });
  const fresh = { id: 'c', revision: 1, values: { 'Landed Rate (₹/Ltr)': '112' } }, freshWaiting = { ...fresh, rateApproval: waitingApproval(fresh) };
  const used = effectiveRates([approved, waiting, freshWaiting]);
  assert.deepEqual(used.map(row => [row.id, row.values['Landed Rate (₹/Ltr)']]), [['a', '109.5'], ['b', '109.5']]);
  const again = { ...edited, revision: 3, previousApproval: waiting.rateApproval, changes: [...edited.changes, { revision: 3, snapshot: { values: {} } }] };
  assert.deepEqual(waitingApproval(again).fallback, { 'Landed Rate (₹/Ltr)': '109.5' }, 'editing a waiting rate keeps the approved one meanwhile');
  assert.equal(effectiveRates([{ ...approved, rateApproval: { status: 'approved' } }]).length, 1);
  assert.match(rateKind.summary(rateDoc({ ...approved, code: 'RATE-1' }, { id: 'pratik', name: 'Pratik Bisen' })).caption, /Rate Master RATE-1[^]*Saved by: Pratik Bisen/);
  assert.equal(rateKind.approversPath, '/rate-approvers');
});
