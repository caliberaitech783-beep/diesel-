import assert from 'node:assert/strict';
import test from 'node:test';
import { byId } from './catalog.mjs';
import { documentLocationCode, documentModuleCode, documentNumberLabel } from './document-numbering.mjs';
import { siteDocumentSeries } from './site-document-number.mjs';

test('document labels follow CMLL / module / site / financial year / five digit serial',()=>{
  assert.equal(documentNumberLabel('E1','Dudhichua OC','26-27'),'CMLL/IND/DOB/26-27');
  assert.equal(documentNumberLabel('E2','Majri OC','26-27'),'CMLL/POD/MOB/26-27');
  assert.equal(documentNumberLabel('E3','Sasti','26-27'),'CMLL/PAD/SCO/26-27');
  assert.equal(documentNumberLabel('E5','Jayant OC','26-27'),'CMLL/MIN/JOC/26-27');
  assert.equal(documentNumberLabel('E6','Dudhichua East OC','26-27'),'CMLL/INS/DEO/26-27');
  assert.equal(documentNumberLabel('E7','Sasti OC','26-27')+'/00001','CMLL/GRN/SCO/26-27/00001');
});

test('site aliases share one short location code and each workflow has its own company code',()=>{
  assert.equal(documentLocationCode('Jayant'),'JOC');
  assert.equal(documentLocationCode('Jayant OC'),'JOC');
  assert.equal(documentLocationCode('Dudhichua OC'),'DOB');
  assert.equal(documentLocationCode('Majri OC'),'MOB');
  assert.equal(documentLocationCode('Sasti OC'),'SCO');
  assert.deepEqual(['E1','E2','E3','E5','E6','E7'].map(documentModuleCode),['IND','POD','PAD','MIN','INS','GRN']);
  assert.equal(documentModuleCode('E4'),'DSD');
  for(const type of Object.keys(byId)) assert.match(documentModuleCode(type),/^[A-Z0-9]{2,4}$/);
  assert.throws(()=>documentModuleCode('unknown'),/No document number code/);
});

test('approved site series keep their next number while using the short financial year and Diesel codes',()=>{
  const doc={type:'E3',site:'Sasti',day:'2026-03-31'};
  const config={numbering:[{entry:'e3',financialYear:'2025-26',next:7,prefix:'LEGACY',siteWise:true}],locations:[]};
  assert.deepEqual(siteDocumentSeries(doc,config),{
    scope:'SCO',year:'25-26',next:7,label:'CMLL/PAD/SCO/25-26',
  });
  assert.throws(()=>siteDocumentSeries({...doc,type:'E6'},{...config,numbering:[]}),/Approve a single Document Numbering Master/);
});
