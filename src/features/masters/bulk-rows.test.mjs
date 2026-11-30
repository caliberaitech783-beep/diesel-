import assert from 'node:assert/strict';
import test from 'node:test';
import { findRecordSheet, maxBulkRows, readRecordRows } from './assets/bulk-rows.mjs';
import { masterDefinition } from './records-fields.mjs';

const importable = slug => masterDefinition(slug).fields.filter(field => field.type !== 'file' && !field.readOnly)
  .map(({ key, label, type, options, aliases }) => ({ key, label, type, options, aliases }));

test('a templates workbook sheet with title rows imports one record per row', () => {
  const rows = [
    ['DIESEL RATE MASTER  —  New for Pulse'], ['Price notification per supplier and depot; rates are per KL.'], [], ['New in Pulse'],
    ['Supplier *', 'Depot *', 'Price basis (EXMI / Delivered) *', 'Effective from *', 'Effective to', 'Basic rate (₹/Ltr) *', 'Excise duty (₹/Ltr) *',
      'AID (₹/Ltr)', 'Discount amount (₹/Ltr)', 'Landed Rate (₹/Ltr) *', 'Old iBoss column'],
    ['SUP-1', 'Jamnagar', 'exmi', '19-11-2026', '', '1,00,000', '20000', '25', '', '150000', 'ignored'],
    [], ['SUP-2', 'Nagpur', 'Delivered', '2026-12-01', '1/3/2027', '90000.50', '0', '0', '', '', ''],
  ];
  const { records, unused } = readRecordRows(rows, importable('diesel-rate-master'));
  assert.deepEqual(unused, ['Landed Rate (₹/Ltr) *', 'Old iBoss column']);
  assert.deepEqual(records.map(record => record.row), [6, 8]);
  assert.deepEqual(Object.fromEntries(records[0].values), { Supplier: 'SUP-1', Depot: 'Jamnagar', 'Price basis (EXMI / Delivered)': 'EXMI',
    'Effective from': '2026-11-19', 'Basic rate (₹/Ltr)': '100000', 'Excise duty (₹/Ltr)': '20000', 'AID (₹/Ltr)': '25' });
  assert.equal(Object.fromEntries(records[1].values)['Effective to'], '2027-03-01');
});

test('repeated column names follow the form order, and unusable files are refused', () => {
  const fields = importable('driver-master');
  const pair = fields.filter(field => field.label === 'Remark');
  assert.deepEqual(pair.map(field => field.key), ['Attendance and settings / Remark', 'Qualification / Remark']);
  const { records } = readRecordRows([['Employee Code', 'Employee Name', 'Remark', 'Remark'], ['1001', 'Operator one', 'first', 'second']], fields);
  assert.deepEqual(records[0].values.slice(2), [[pair[0].key, 'first'], [pair[1].key, 'second']]);
  const byKey = readRecordRows([['Employee Code', 'Employee Name', pair[1].key], ['1002', 'Operator two', 'direct']], fields);
  assert.deepEqual(byKey.records[0].values[2], [pair[1].key, 'direct']);
  assert.throws(() => readRecordRows([['Name', 'Quantity'], ['x', '1']], fields), /no header row/);
  assert.throws(() => readRecordRows([['Employee Code', 'Employee Name'], ['', '']], fields), /no records/);
  const many = [['Employee Code', 'Employee Name'], ...Array.from({ length: maxBulkRows + 1 }, (_, index) => [String(index), 'Name'])];
  assert.throws(() => readRecordRows(many, fields), /up to 500/);
  assert.equal(findRecordSheet(['Index', 'Tax Master', 'GST Master'], 'Tax Master (TDS)'), 'Tax Master');
  assert.equal(findRecordSheet(['Index', 'GST Master'], 'GST Master'), 'GST Master');
  assert.equal(findRecordSheet(['Sheet1'], 'GST Master'), 'Sheet1');
});

test('the owner’s rate sheet imports under its own headings, and the worked-out columns are left to the form', () => {
  const rows = [
    ['Location', 'Supplier', 'Depot', 'Price basis (EXMI / Delivered)', 'Effective from', 'Effective to', 'Basic rate (₹/Ltr)', 'Discount (₹/Ltr) on Basisc price', 'Excise duty (₹/Ltr)',
      'Additional Excise duty (₹/Ltr)', 'Special Additional Excise duty (₹/Ltr)', 'AID (₹/Ltr)', 'CST', 'Landed Rate', 'Discount type (invoice discount / post-sale discount)',
      'Freight rate (₹/Ltr)', 'Gross landed cost (₹/Ltr)', 'Net landed cost (₹/Ltr)'],
    [],
    ['CMPL Madhya Pradesh', 'RELIANCE INDUSTRIES LTD(BG)', 'HAJIRA', 'EXMI', '2026-11-25', '', '117.22176', '1.65', '1.8', '2', '0', '4', '18.62', '143.65', '0.5', '5.90', '149.55', '149.55'],
  ];
  const { records, unused } = readRecordRows(rows, importable('diesel-rate-master'));
  assert.deepEqual(unused, ['Landed Rate', 'Gross landed cost (₹/Ltr)', 'Net landed cost (₹/Ltr)']);
  assert.equal(Object.fromEntries(records[0].values)['CST (₹/Ltr)'], '18.62', 'the sheet’s CST is read as typed');
  const values = Object.fromEntries(records[0].values);
  assert.equal(values['Discount (₹/Ltr) on Basic price'], '1.65');
  assert.equal(values['Discount amount (₹/Ltr)'], '0.5');
  assert.equal(values['AID (₹/Ltr)'], '4');
});
