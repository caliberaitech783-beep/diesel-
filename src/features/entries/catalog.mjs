import { debitNoteGstRates, debitNoteModules, debitNoteReasons, debitNoteTransTypes } from './assets/debit-note-figures.js';
import { freightTypes, olderFreightTypes } from './freight-modes.mjs';
import { review, storageLabels } from './review-masters.mjs';
import { inHouseTransporter } from './freight-modes.mjs';
import { paymentModes } from './assets/purchase-order-rates.js';
import { breakupColumns, deliveryColumns, footerColumns } from './purchase-order.mjs';
import { accountVendors } from './account-vendors.mjs';
import { entrySites } from './entry-sites.mjs';
import { natureOfSupply } from './assets/supplier-bill-figures.js';
import { voucherTypes, voucherModes } from './voucher-kinds.mjs';
import { documentTypeField } from './document-types.mjs';

const text = (key,label,optional=false) => ({key,label,type:'text',optional});
const number = (key,label,optional=false) => ({key,label,type:'number',optional});
const date = (key,label) => ({key,label,type:'date'});
const pick = (key,label,options,optional=false) => ({key,label,type:'select',options,optional});
const link = (key,label,source) => ({key,label,type:'link',source});
// A party chosen from the Account Master. The choices are read when they are needed, so an account saved a moment ago is among them.
const party = (key,label,first=[]) => ({key,label,type:'select',optional:false,get options(){ return [...new Set([...first,...accountVendors.map(vendor=>vendor.name)])]; }});
const photo = (key,label) => ({key,label,type:'file',multiple:true});
const reason = pick('reason','Reason code',review.reasons,true);
const remarks = text('remarks','Remarks',true);
const bowser = pick('bowser','Bowser',[review.bowser.label]);
const tank = pick('tank','Underground tank',[review.tank.label]);
const vehicle = pick('vehicle','Vehicle or fleet number',Object.keys(review.vehicles));
const driver = pick('driver','Driver',[review.driver]);
const start = number('start','Bowser meter start (L)'), end = number('end','Bowser meter end (L)');
const before = number('before','Dip before (cm)'), after = number('after','Dip after (cm)');
const gate = link('gate','Tanker gate entry','E5'), grn = link('grn','GRN & Department Inspection','E7');
const po = link('po','Purchase order','E2');

// The code shown on screen. With the gate entry merged into the goods receipt note, Inspection and the note move up one.
// Records, links and document numbers keep the entry's own id.
const shownCodes = { E6:'E5', E7:'E6', E18:'MI' };

export const entries = [
  ['E1','Diesel indent','Buy','Site In-charge',[number('litres','Quantity'),
    {...pick('unit','Unit',['Litre']),default:'Litre'},
    {...number('requiredBy','Required by (days)'),step:1,min:0,max:3650},{...number('sanctionQuantity','Sanction quantity',true),min:0},reason,remarks]],
  ['E2','Purchase order','Buy','Procurement Executive',[link('indent','Approved indent','E1'),{...pick('type','PO type',['Bulk','Retail']),default:'Bulk'},party('supplier','Supplier',[review.supplier,review.pump]),text('depot','Lifting location'),pick('basis','Delivery basis',['Delivered','Ex-depot','To Bill']),pick('freightBy','Freight by',['In House','Outsourced'],true),number('kl','Quantity (KL)',true),Object.assign(party('transporter','Transporter',[review.transporter,inHouseTransporter.name]),{optional:true,typed:true}),text('vehicleNo','Vehicle No.',true),text('amendOf','Amendment of',true),text('amendReason','Reason for amendment',true),number('tolerance','Lower transit tolerance (%)',true),pick('terms','Payment terms',['Advance','Credit'],true),
    // Single-page purchase order. Optional here so earlier KL orders stay valid; purchase-order.mjs requires them on new orders.
    {...date('deliveryDate','Expected Delivery Date'),optional:true},text('undersigned','Undersigned (employee)',true),
    pick('transactionType','Transaction type',['Inter State','Intra State'],true),pick('supplyNature','Supply nature',['Non-GST Supplies','Taxable Supplies','GST Supplies'],true),
    text('freightContract','Freight contract No.',true),number('freightRate','Freight rate (₹/L)',true),pick('loadingOnGross','Landing on gross',['Yes','No'],true),
    number('litres','Diesel Qty (L)',true),number('rateBefore','Rate before discount (₹/L)',true),number('rateAfter','Gross Invoice Rate (₹/L)',true),number('landedRate','Landed rate saved (₹/L)',true),
    number('exciseRate','Basic excise duty (₹/L)',true),number('vatPercent','VAT (%)',true),
    pick('shortageFrom','Shortage deduction from',['Transporter','Vendor'],true),pick('shortageMethod','Shortage deduction method',['None','Percent','Fixed'],true),
    number('freightDeductionRate','Freight deduction rate',true),number('advanceAmount','Advance amount (₹)',true),
    text('paymentAdviceLocation','Payment advice location',true),text('paymentAdviceNo','Payment advice No.',true),
    pick('paymentMode','Payment mode',paymentModes,true),text('paymentBank','Cash / Bank',true),text('paymentRef','Cheque / Reference No.',true),{...date('paymentRefDate','Cheque / Reference date'),optional:true},
    pick('paymentUrgent','Is urgent',['Yes','No'],true),text('tdsNature','TDS nature',true),text('tdsPayee','TDS payee category',true),number('tdsPercent','TDS (%)',true),number('tdsBase','TDS deductible amount (₹)',true),number('tdsAmount','TDS amount (₹)',true),
    text('paymentNarration','Narration',true),
    {key:'footerRows',label:'Footer heads',type:'rows',columns:footerColumns,optional:true},
    {key:'rateBreakup',label:'Rate breakup',type:'rows',columns:breakupColumns,optional:true},
    {key:'deliveries',label:'Delivery / diversion schedule',type:'rows',columns:deliveryColumns,optional:true}]],
  ['E3','Payment advice','Buy','Accounts Executive',[{...po,optional:true},number('amount','Amount to pay (₹)',true),
    {key:'references',label:'Payment references',type:'rows',optional:true,columns:[text('reference','Reference'),pick('kind','Reference module',['Bill','Order']),number('amount','Selected amount (₹)')]},
    text('location','Location',true),number('tds','TDS amount (₹)',true),number('tdsPercent','TDS %',true),number('tdsBase','TDS deductible amount (₹)',true),number('tdsBasic','Basic amount for TDS (₹)',true),number('surcharge','Surcharge on TDS (₹)',true),number('cess','Cess on TDS (₹)',true),
    pick('mode','Mode',['RTGS','NEFT','IMPS','Cheque','Cash'],true),text('bank','Cash / Bank',true),text('printName','Print name',true),text('utrNo','UTR number',true),text('party','Party name',true),text('tdsNature','TDS nature',true),text('narration','Narration',true),
    {...photo('evidence','Supporting documents'),optional:true},remarks]],
  // One dispatch against an approved purchase order: where, when, how much, on which vehicle and by which transporter.
  ['E4','Delivery / Diversion Schedule','Buy','Procurement Executive',[po,text('location','Location',true),date('deliveryDate','Expected Delivery Date'),
    pick('deliveryLocation','Delivery location',[...entrySites.map(site=>site.name),'CMPL Madhya Pradesh','CMPL Nagpur','CMPL Chandrapur']),
    {...pick('item','Item name',[review.item]),default:review.item},number('litres','DSL Qty (L)'),
    text('vehicleNo','Vehicle No.'),Object.assign(party('transporter','Transporter'),{typed:true})]],
  ['E5','Gate entry','Receive','Site Store',[po,pick('scenario','Receipt scenario',['UG tank','Direct to bowsers']),pick('transporter','Transporter',[review.transporter]),text('truck','Truck registration'),text('driver','Driver name'),text('mobile','Driver mobile'),date('fitness','Fitness valid until'),date('licence','Explosive licence valid until'),text('invoice','Supplier invoice number'),date('invoiceDate','Invoice date'),number('litres','Invoice quantity (L)'),text('eway','E-way bill number'),text('seals','Compartment seal numbers (comma-separated)'),pick('intact','Seals intact',['Yes','No']),photo('sealPhotos','Compartment seal photos'),photo('billPhoto','Bill photo')]],
  ['E6','Inspection','Receive','Site Store',[gate,number('density','Observed density (kg/m³)'),number('temperature','Temperature (°C)'),pick('instrument','Measuring instrument',[review.instrument]),{...tank,optional:true},{...before,optional:true},{...after,optional:true},pick('decision','Decision',['Accept','Accept with shortage','Accept part, reject part','Reject']),number('rejected','Rejected litres sent back with the tanker',true),reason,photo('evidence','Inspection note and dip photos')]],
  // What arrived against a Delivery / Diversion Schedule, recorded before the goods receipt note. Party, material and scheduled quantity
  // come from the schedule and its purchase order, so they are not fields here.
  ['E18','Material In/Gate Entry','Receive','Site Store',[link('ds','Delivery / Diversion Schedule','E4'),text('receivingSite','Site',true),text('location','Location',true),text('gateTime','Gate Entry Time (IST)',true),pick('gateAmPm','AM / PM',['AM','PM'],true),
    text('invoiceNo','Invoice No.',true),{...date('invoiceDate','Invoice date'),optional:true},number('invoiceAmount','Invoice amount (₹)',true),
    text('vehicleNo','Vehicle No.',true),pick('freightType','Freight type',[...freightTypes,...olderFreightTypes],true),
    text('transporter','Transporter',true),text('lrNo','LR No.',true),{...date('lrDate','LR date'),optional:true},
    // What the supplier's invoice states beyond its number, date and amount; rates are per litre.
    text('supplierName','Supplier Name on the Invoice',true),text('dcpiNo','DCPI No.',true),number('invoiceQty','Invoice quantity (L)',true),text('dispatchAt','Dispatch date and time',true),
    text('deliveryNo','Delivery No.',true),text('shipmentNo','Shipment No.',true),text('sealNos','Seal numbers',true),text('driverName','Driver name',true),text('driverLicence','Driver licence No.',true),
    number('loadingDensity','Density at 15 °C',true),number('loadingTemperature','Loading temperature (°C)',true),
    number('rateBasic','Basic rate (₹/L)',true),number('rateExcise','Excise duty (₹/L)',true),number('rateAddlExcise','Additional excise duty (₹/L)',true),
    number('rateSpecial','Special additional duty (₹/L)',true),number('rateAid','AID cess (₹/L)',true),number('rateCstPercent','VAT (%)',true),number('rateCst','VAT (₹/L)',true),
    number('litres','Dispatched quantity (L)',true),{...photo('invoiceFile','Invoice document'),optional:true}]],
  // Gate entry and goods receipt in one entry, raised by the store. An older note generated from a gate entry keeps its own details.
  // The form asks for more than the rule insists on: what the form marks as required is checked there, so receipts saved before these boxes existed stay valid.
  ['E7','GRN & Department Inspection','Receive','Site Store',[text('receivingSite','Site',true),text('materialIn','Material In No.',true),text('location','Location',true),documentTypeField('E7',{key:'docType',optional:false,earlier:['Purchase','Other','Inter Unit Transfer Order']}),
    party('supplier','Party name'),{...po,optional:true},{...link('ds','Delivery / diversion schedule','E4'),optional:true},
    Object.assign(party('transporter','Transporter name',[inHouseTransporter.name]),{typed:true}),text('vehicleNo','Vehicle No.'),pick('vehicleType','Vehicle type',['Tanker','Truck','Other'],true),
    text('driverName','Driver name',true),text('lrNo','LR No.',true),{...date('lrDate','LR date'),optional:true},pick('freightType','Freight type',[...freightTypes,...olderFreightTypes],true),
    text('freightContract','Freight contract',true),number('freightRate','Freight rate',true),pick('freightInBill','Freight include in bill',['Yes'],true),
    text('unloadedBy','Unloaded by',true),text('unloader','Unloader',true),
    pick('refDocType','Reference document type',['Bill','Purchase Order','Invoice','Delivery Challan','LR','Other'],true),text('refDocNo','Invoice / reference document No.',true),
    {...date('refDocDate','Invoice / reference date'),optional:true},number('refAmount','Invoice / reference amount (₹)',true),text('freightEntryNo','Freight entry No.',true),
    text('freightVoucherNo','Freight voucher No.',true),pick('otherSubstance','Other substance',['No','Yes'],true),
    {...date('loadingDate','Loading date'),optional:true},text('loadingTime','Loading time',true),number('loadingDensity','Loading density',true),number('loadingTemperature','Loading temperature (°C)',true),
    {...date('receiveDate','Receiving date'),optional:true},text('receiveTime','Receiving time',true),number('unloadingDensity','Receiving density',true),number('unloadingTemperature','Receiving temperature (°C)',true),text('dipTime','Dip time',true),
    {key:'compartments',label:'Diesel compartment details',type:'rows',optional:true,columns:[text('compartment','Compartment',true),number('loadQty','Loading qty (L)',true),number('recvQty','Received qty (L)',true),
      pick('dipLevel','Dip level',['OK','Not OK','Not Applicable'],true),number('shortMm','Shortage (MM)',true),number('shortLitres','Shortage (L)',true),text('remark','Remark',true)]},
    {key:'materials',label:'Material details',type:'rows',columns:[text('material','Material name'),number('invoiceQty','Diesel invoice qty (L)'),number('receivedQty','Diesel received qty (L)'),number('rate','Diesel rate (₹/L)')]},
    {key:'storage',label:'Storage allocation',type:'rows',columns:[text('storage','Storage location'),number('litres','Diesel qty (L)')]},
    text('inspectionNo','Inspection No.',true),{...date('inspectionDate','Inspection date'),optional:true},number('acceptedQty','Accepted qty (L)',true),text('inspector','Inspector',true),
    {...photo('unloadingSlip','Unloading slip'),missing:'The GRN was not saved: the Unloading Slip is not attached. Choose it (PDF, JPG or PNG, up to 5 MB) under Attachments, then save again.'},{...photo('invoiceFile','Invoice'),optional:true}]],
  // The Purchase Bill & Pass form: the bill of one posted GRN, saved first and then passed. Bill quantity, rate and invoice
  // discount belong to bills matched before that form and stay readable on them.
  ['E8','Purchase bill','Money','Accounts Executive',[grn,documentTypeField('E8'),text('location','Location',true),text('party','Party name',true),text('bill','Bill No.'),date('billDate','Bill date'),
    pick('supplyNature','Nature of supply',natureOfSupply,true),text('companyGstin','Company GSTIN',true),text('remark','Remark',true),
    number('bedRate','Basic excise duty (₹/L)',true),number('vat','VAT (%)',true),text('roundOff','Round off (₹)',true),
    {...date('passDate','Purchase Bill Posting Date'),optional:true},text('tdsNature','TDS nature',true),number('tdsPercent','TDS (%)',true),
    {...photo('invoiceFile','Invoice attachment'),optional:true},
    number('litres','Bill quantity (L)',true),number('rate','Bill rate (₹/KL)',true),number('discount','Invoice discount (₹/KL)',true)]],
  // The Freight Advice form: one transporter bill for many trips (posted GRNs). Older debit notes hold one GRN and no trips.
  ['E9','Freight bill','Money','Accounts Executive',[{...grn,optional:true},text('bill','Freight bill number',true),{...date('billDate','Freight bill date'),optional:true},
    text('location','Location',true),text('party','Transporter',true),{...date('fromDate','From date'),optional:true},{...date('toDate','To date'),optional:true},
    text('freightType','Freight type',true),text('transType','Trans. type',true),text('supplyNature','Supply nature',true),text('footerNature','Footer nature',true),
    text('gstMode','GST on freight',true),text('tdsRate','TDS rate',true),text('tdsOn','TDS calculated on',true),text('passOn','Pass on qty',true),text('rateRule','Rate rule',true),
    text('itemFooter','Item wise footer',true),text('roundTds','Round TDS',true),text('remark','Remark',true),
    {key:'trips',label:'Trip-wise freight',type:'rows',optional:true,columns:[text('grn','GRN'),number('billRate','Rate (₹/L)',true),text('toleranceMode','Tolerance',true),
      number('tolerance','Tolerance value',true),number('dedRate','Ded. rate (₹/L)',true),text('unit','Unit',true)]}]],
  ['E10A','UG tank to bowser','Store and issue','Point operator',[tank,bowser,before,after,start,end,photo('evidence','Meter photos'),reason]],
  ['E10B','Tank truck to bowser','Store and issue','Bowser operator',[gate,bowser,start,end,photo('evidence','Meter photos')]],
  ['E10C','Tank truck empty confirmation','Store and issue','Bowser operator',[gate,pick('empty','Confirm tanker is empty',['Yes']),photo('evidence','Empty compartment photos'),reason]],
  ['E11','Vehicle fuel issue','Store and issue','Bowser operator',[bowser,vehicle,driver,number('reading','Vehicle hour meter'),start,end,photo('evidence','Vehicle meter photo'),reason]],
  // Diesel charged to an outside transporter at the market rate: no shift and no meter reading, vehicle and driver typed.
  ['E25','Diesel Chargeable Issue','Store and issue','Bowser operator',[text('documentType','Document type'),text('location','Location'),text('storage','Storage Location'),text('party','Transporter Name'),
    text('vehicle','Vehicle No.'),text('driver','Driver Name'),number('litres','Diesel Qty (L)'),number('rate','Rate (₹/L)'),remarks]],
  ['E12','Inter-site transfer','Store and issue','Site Store',[pick('from','Sending storage',storageLabels),pick('to','Receiving storage at other site',storageLabels),bowser,driver,number('sent','Dispatched litres'),photo('evidence','Dispatch meter photo'),reason]],
  // A request for diesel from another site: the receiving site asks, the sending site approves and dispatches, and the
  // receiving site records what arrived. Dispatch and receipt are recorded on the same entry, step by step.
  ['E19','Inter Unit Transfer','Store and issue','Site Store',[documentTypeField('E19'),text('fromSite','From Site'),text('toSite','To Site'),text('item','Item'),{...number('litres','Qty Requested (L)'),step:1},
    text('requestedBy','Requested By'),pick('freightType','Freight Type',[...freightTypes,...olderFreightTypes],true),pick('dispatchCategory','Dispatch Category',['GST Intra State','GST Inter State'],true),
    pick('supplyNature','Supply Nature',['Non-GST supplies'],true)]],
  // Diesel moved between the bowsers, tankers and tanks of one site.
  // Stock Journal: an excess (Increase, at a typed rate) or shortage (Decrease, at the stock's own rate) in storage locations of a site.
  ['E22','Stock Journal','Store and issue','Site Store',[text('location','Location'),pick('adjustment','Stock adjustment',['Increase','Decrease']),
    number('litres','Diesel Qty (L)'),{...number('rate','Rate (₹/L)'),optional:true},remarks,
    {key:'allocations',label:'Storage Location',type:'rows',columns:[text('storage','Storage Location'),number('litres','Qty (L)')]},photo('attachments','Attachments')]],
  ['E20','Internal Transfer','Store and issue','Site Store',[text('place','Location'),text('item','Item'),text('fromStorage','From (Bowser / Tanker)'),text('transferredBy','Transferred By'),remarks,
    {key:'transfers',label:'Transfer To',type:'rows',columns:[text('to','To (Bowser / Tanker)'),number('litres','Diesel Qty (L)')]}]],
  ['E13','Contractor recovery','Money','Accounts Executive',[pick('party','Recovery party',Object.keys(review.recoveryParties)),date('fromDate','Period from'),date('toDate','Period to'),pick('method','Recovery method',['Deduct from hire bill','Chargeable debit note'])]],
  // A Payment, Receipt, Journal or Contra voucher: Dr and Cr account lines from the Account Master that must balance.
  ['E23','Debit note','Money','Accounts Executive',[text('location','Location'),party('party','Party name'),pick('transType','Trans. type',debitNoteTransTypes),pick('reason','Reason for issuing',debitNoteReasons),
    pick('refModule','Reference module',debitNoteModules,true),text('refNo','Reference no.',true),text('partyInvoiceNo','Party invoice no.',true),{...date('partyInvoiceDate','Party invoice date'),optional:true},
    {key:'lines',label:'Item details',type:'rows',columns:[text('description','Description'),text('sac','SAC',true),number('qty','Qty'),text('unit','Unit',true),number('rate','Rate (₹)')]},
    pick('gstRate','GST rate (%)',debitNoteGstRates),text('creditAccount','Account to credit',true),text('remark','Remark',true)]],
  ['E21','Voucher','Money','Accounts Executive',[text('location','Location'),pick('voucherType','Doc type',voucherTypes),text('autoRef','Auto Ref',true),
    pick('mode','Mode',voucherModes,true),text('bank','Bank',true),text('instrumentNo','Cheque / DD / UTR No.',true),{...date('instrumentDate','Instrument date'),optional:true},
    {key:'lines',label:'Account entries',type:'rows',columns:[pick('side','Dr / Cr',['Dr','Cr']),text('account','Account Head'),number('amount','Amount (₹)'),text('bank','Bank line',true)]},
    text('narration','Narration'),{...photo('attachment','Attachment'),optional:true}]],
  // Manual voucher: keyed in by hand, Dr and Cr lines on any Account Master ledger, optional quantity, posts on save.
  ['E24','Manual voucher','Money','Accounts Executive',[text('location','Location'),pick('voucherType','Doc type',voucherTypes),text('autoRef','Auto Ref',true),
    pick('mode','Mode',voucherModes,true),text('bank','Bank',true),text('instrumentNo','DD / Ch No.',true),text('remark','Remark',true),
    {key:'lines',label:'Particulars',type:'rows',columns:[pick('side','Dr / Cr',['Dr','Cr']),text('division','Division',true),text('account','Particulars'),number('quantity','Quantity',true),number('amount','Amount (₹)')]},
    text('narration','Common Narration'),{...photo('attachment','Attachment'),optional:true}]],
  ['E14','Retail pump purchase','Store and issue','Site Store',[pick('pump','Retail pump',[review.pump]),vehicle,text('slip','Slip number'),date('slipDate','Slip date'),number('litres','Litres'),number('rate','Rate on slip (₹/L)'),number('total','Slip amount (₹)'),number('reading','Kilometre reading'),photo('evidence','Slip photo')]],
  ['E15','Daily count and reconciliation','Control','Point operator',[number('dip','UG tank dip (cm)'),number('bowserCount','Bowser measured stock (L)'),reason,{...photo('evidence','Variance evidence'),optional:true}]],
  ['E16','Correction request','Control','Original maker',[link('target','Posted entry','correctable'),pick('field','Field to correct',['remarks','reading','rate','total','litres','discount']),text('value','Corrected value'),{...reason,optional:false},photo('evidence','Correction evidence')]],
  ['E17','Month-end close','Control','Head – Accounts',[{key:'month',label:'Month to close',type:'month'},remarks]],
].map(([id,name,group,maker,fields])=>({id,name,group,maker,fields,code:shownCodes[id]??id}));
export const byId = Object.fromEntries(entries.map(entry=>[entry.id,entry]));

// A correction may change any typed value or the reason code on an entry its maker posted.
// Paid payment advices, generated GRNs, month closes and corrections themselves are not corrected this way.
export const correctionTypes = entries.filter(entry=>entry.maker && !['E3','E7','E16','E17'].includes(entry.id)).map(entry=>entry.id);
export const correctableFields = type => (byId[type]?.fields ?? [])
  .filter(field=>['number','text','date'].includes(field.type) || field.key==='reason');
// Values that change litres or rupees also need Head – Accounts.
export const moneyField = key => !['reading','temperature','density','requiredBy','billDate','slipDate','fromDate','toDate','remarks','reason','bill','slip','invoice','seals','eway'].includes(key);
{
  const labels = new Map();
  for (const type of correctionTypes) for (const field of correctableFields(type)) if (!labels.has(field.key)) labels.set(field.key, field.label);
  const field = byId.E16.fields.find(item=>item.key==='field');
  field.options = [...labels.keys()];
  field.optionLabels = labels;
}
