import assert from 'node:assert/strict';
import test from 'node:test';
import { setSavedMaster } from './live-masters.mjs';
import { documentTypesFor, documentTypeOptions } from './document-types.mjs';
import { byId } from './catalog.mjs';
import { validateFields, businessDay } from './entry-rules.mjs';
import { fuelIssueDefinition } from './fuel-issue-masters.mjs';
import { fuelIssuePage } from './fuel-issue-fields.mjs';
import { supplierBillFields } from './supplier-bill-fields.mjs';
import { supplierBillPass } from './supplier-bill.mjs';
import { masters, listedMasters } from '../masters/catalog.mjs';
import { documentTypeModules } from '../masters/document-type-master.mjs';
import { companyRecords } from '../company-records/company-records.mjs';

const day = businessDay();
const record = (name, module, Status = 'Active', status = 'saved') => ({ id: name, code: name, name, status, values: { 'Document Type Name': name, 'To be Used in (Module)': module, Status } });

test('the Document Type Master is on Master Data and holds the eight types of the sheet, each under its module', () => {
  assert.ok(listedMasters.some(master => master.slug === 'document-type-master' && master.name === 'Document Type Master'));
  const fields = masters.find(master => master.slug === 'document-type-master').sections[0].fields;
  assert.deepEqual(fields.map(field => field.label), ['Document Type Name', 'To be Used in (Module)', 'Status']);
  assert.deepEqual(fields[1].options, documentTypeModules);
  assert.deepEqual(companyRecords('document-type-master').map(row => [row.code, row.values['To be Used in (Module)']]).sort(), [
    ['CHARGEABLE', 'Vehicle fuel Issue'], ['CONSUMPTION', 'Vehicle fuel Issue'], ['GRN', 'GRN & Department Inspection'],
    ['Inter Unit Transfer', 'Inter Unit Transfer'], ['Internal Transfer', 'Internal Transfer'], ['ISSUE RETURN', 'ISSUE RETURN'],
    ['PURCHASE', 'Purchase Bill'], ['PURCHASE RETURN', 'Purchase Bill']].sort());
});

test('each module offers only its own document types', () => {
  assert.deepEqual(documentTypesFor('E11'), ['CONSUMPTION'], 'a Vehicle fuel issue is always CONSUMPTION; CHARGEABLE is not offered');
  assert.deepEqual(documentTypesFor('E7'), ['GRN']);
  assert.deepEqual(documentTypesFor('E19'), ['Inter Unit Transfer'], 'Internal Transfer is not offered on the Inter Unit Transfer');
  assert.deepEqual(documentTypesFor('E8'), ['PURCHASE', 'PURCHASE RETURN']);
  assert.deepEqual(documentTypesFor('E2'), [], 'a module without a Document Type box offers none');
  // Nothing is chosen on a new entry; a saved entry keeps the type it was saved with.
  assert.equal(documentTypeOptions('E8'), '<option value="" selected>Select type</option><option>PURCHASE</option><option>PURCHASE RETURN</option>');
  assert.equal(documentTypeOptions('E7', 'Purchase'), '<option value="">Select type</option><option>GRN</option><option selected>Purchase</option>');
});

test('the forms show the box as a searchable drop-down and saving refuses a type of another module', () => {
  const bill = supplierBillFields({ site: 'Jayant OC', businessDay: day, supplierBills: { bills: [], drafts: [] }, tdsRates: [] },
    { id: 'n', type: 'E8', site: 'Jayant OC', day, rev: 0, status: 'Draft', data: {}, result: {} }, byId.E8, []);
  assert.match(bill, /Document Type<b class="req"[^>]*>\*<\/b><\/label><select name="documentType" data-required="true" data-smart[^>]*><option value="" selected>Select type<\/option><option>PURCHASE<\/option><option>PURCHASE RETURN<\/option><\/select>/);
  const issue = fuelIssuePage({ id: 'u', name: 'Operator' }, { today: day, vehicles: [], drivers: [], locations: [], storages: {}, last: {}, entries: [] });
  assert.match(issue, /<label for="m_doc">Document Type<span class="req">\*<\/span><\/label><input id="m_doc" value="CONSUMPTION" readonly aria-readonly="true" tabindex="-1">/);
  assert.doesNotMatch(issue, /CHARGEABLE/);

  const field = (definition, key = 'documentType') => ({ fields: [definition.fields.find(item => item.key === key)] });
  assert.deepEqual(validateFields(field(fuelIssueDefinition()), { documentType: 'CONSUMPTION' }), { documentType: 'CONSUMPTION' });
  assert.throws(() => validateFields(field(fuelIssueDefinition()), { documentType: 'CHARGEABLE' }), /Choose a listed Document type/);
  assert.throws(() => validateFields(field(fuelIssueDefinition()), { documentType: 'PURCHASE' }), /Choose a listed Document type/);
  assert.throws(() => validateFields(field(byId.E8), { documentType: 'GRN' }), /Choose a listed Document type/);
  assert.throws(() => validateFields(field(byId.E19), { documentType: 'CONSUMPTION' }), /Choose a listed Document type/);
  assert.deepEqual(validateFields(field(byId.E19), { documentType: 'Inter Unit Transfer' }), { documentType: 'Inter Unit Transfer' });
  assert.throws(() => validateFields(field(byId.E19), { documentType: 'Internal Transfer' }), /Choose a listed Document type/);
  assert.deepEqual(validateFields(field(byId.E7, 'docType'), { docType: 'GRN' }), { docType: 'GRN' });
  assert.deepEqual(validateFields(field(byId.E7, 'docType'), { docType: 'Purchase' }), { docType: 'Purchase' }, 'a GRN saved before the master keeps its type');
  assert.throws(() => validateFields(field(byId.E7, 'docType'), {}), /Enter Document type/);
});

test('a Purchase Bill is not passed without its document type', () => {
  const grn = { id: 'g', type: 'E7', site: 'Jayant OC', status: 'Posted', day, number: 'CMLL/GRN/JOC/26-27/00001',
    data: { supplier: 'SANA PETROLEUM', refDocNo: '1', refDocDate: day, materials: [{ material: 'Diesel', invoiceQty: 10, receivedQty: 10, rate: 90 }] }, result: {} };
  assert.throws(() => supplierBillPass({ grn: 'g', location: 'CMPL Madhya Pradesh', party: 'SANA PETROLEUM', bill: '1', billDate: day, supplyNature: 'Non-GST supplies' },
    { doc: { id: 'b', day }, all: [grn], linked: () => grn }), /Select the document type of the Purchase Bill/);
});

test('a type saved in the master is offered at once, and an inactive or deleted one is taken off', () => {
  setSavedMaster('document-type-master', [record('DEBIT NOTE', 'Purchase Bill'), record('PURCHASE RETURN', 'Purchase Bill', 'Inactive'),
    record('CHARGEABLE', 'Vehicle fuel Issue', 'Active', 'deleted'), record('STOCK TRANSFER', 'inter unit transfer')]);
  try {
    assert.deepEqual(documentTypesFor('E8'), ['DEBIT NOTE', 'PURCHASE']);
    assert.deepEqual(documentTypesFor('E11'), ['CONSUMPTION']);
    assert.deepEqual(documentTypesFor('E19'), ['STOCK TRANSFER', 'Inter Unit Transfer']);
    assert.ok(byId.E8.fields.find(item => item.key === 'documentType').options.includes('DEBIT NOTE'));
  } finally { setSavedMaster('document-type-master', []); }
});
