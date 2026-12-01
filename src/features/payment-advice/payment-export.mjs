import { paymentAllocations } from './payment-references.mjs';

export function paymentAdviceCsvRows(doc, sources) {
  const numbers=new Map(sources.map(source=>[source.id,source.type==='E8'?source.data.bill||source.number:source.number]));
  const r=doc.result;
  return [['Advice','Date','Site','Supplier','Account status','Gross INR','TDS INR','Net INR','References','UTR','Payment date','Payment mode','Paying bank','Confirmed by'],
    [doc.number,doc.day,doc.site,r.supplier,r.bank,r.amount,r.tds,r.net,
      paymentAllocations(doc).map(row=>(numbers.get(row.reference)??row.number??row.reference)+' : '+row.amount).join(' | '),
      r.utr,r.paymentDate,r.paymentMode,r.paymentBank,r.confirmedBy]];
}
