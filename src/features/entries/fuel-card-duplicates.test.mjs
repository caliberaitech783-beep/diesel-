import test from 'node:test';
import assert from 'node:assert/strict';
import { cardFingerprint, postedCards, sameCard } from './fuel-card-duplicates.mjs';

const issue = (n, ref, vehicle, litres, extra = {}) => ({ id: 'e' + n, type: 'E11', site: 'Jayant', status: 'Posted', day: '2026-12-17', number: 'CMLL/FUI/JOC/26-27/' + String(n).padStart(5, '0'),
  created: '2026-12-17T10:0' + n + ':00Z', createdBy: 'Store', data: { source: 'Scan & Review', vehicle, litres, shift: 'Morning', storage: 'B-1', reviewedBy: 'Suyog',
  register: JSON.stringify({ ref, bowser: 'B-1', cardHash: 'a'.repeat(64) }) }, ...extra });
const posted = [issue(1, 'r1', 'DMP-101', 120), issue(2, 'r1', 'DMP-102', 95.5), issue(3, 'r1', 'EX 7', 300), issue(4, 'r1', 'GR-2', 60)];

test('the same file is the same card, whatever it reads', () => {
  const pages = [Buffer.from('page one'), Buffer.from('page two')];
  assert.equal(cardFingerprint(pages), cardFingerprint([Buffer.from('page one'), Buffer.from('page two')]));
  assert.notEqual(cardFingerprint(pages), cardFingerprint([Buffer.from('page two'), Buffer.from('page one')]));
  const found = sameCard({ fingerprint: 'a'.repeat(64) }, posted);
  assert.deepEqual([found.how, found.entries, found.litres, found.first, found.last, found.by], ['file', 4, 575.5, 'CMLL/FUI/JOC/26-27/00001', 'CMLL/FUI/JOC/26-27/00004', 'Suyog']);
});

test('another photo of a posted card reads the same: most vehicles and litres repeat near its date', () => {
  const again = sameCard({ day: '2026-12-17', shift: 'Morning', bowser: 'B-1', lines: [{ vehicle: 'dmp 101', litres: 120 }, { vehicle: 'DMP-102', litres: 96 }, { vehicle: 'EX-7', litres: 300 }, { vehicle: 'GR 2', litres: 60 }] }, posted);
  assert.deepEqual([again.how, again.matched, again.total], ['content', 4, 4]);
  assert.ok(sameCard({ day: '2026-12-17', lines: [{ vehicle: 'DMP-101', litres: 120 }, { vehicle: 'DMP-102', litres: 95 }, { vehicle: 'EX-7', litres: 300 }] }, posted), 'three of four lines');
  assert.equal(sameCard({ day: '2026-12-17', lines: [{ vehicle: 'DMP-101', litres: 120 }, { vehicle: 'X-1', litres: 10 }, { vehicle: 'X-2', litres: 20 }, { vehicle: 'X-3', litres: 30 }] }, posted), null, 'one shared line is not the same card');
  assert.equal(sameCard({ day: '2026-12-25', lines: posted.map(doc => ({ vehicle: doc.data.vehicle, litres: doc.data.litres })) }, posted), null, 'a week later is another shift');
  assert.equal(sameCard({ lines: [{ vehicle: 'DMP-101', litres: 150 }, { vehicle: 'DMP-102', litres: 50 }, { vehicle: 'EX-7', litres: 200 }] }, posted), null, 'the same vehicles with other litres are another card');
  assert.equal(postedCards([...posted, { ...issue(5, 'r2', 'DMP-101', 120), status: 'Deleted' }]).length, 1, 'deleted entries are not a posted card');
});
