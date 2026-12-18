import { basicRate as orderBasicRate } from '../entries/supplier-bills.mjs';
import { breakupOf } from '../entries/assets/purchase-order-rates.js';
const cents = value => Math.round((value + Number.EPSILON) * 100) / 100;
const active = doc => !['Draft', 'Returned', 'Superseded'].includes(doc.status);

// Earlier advices link one PO. New advices retain every allocation, including
// a bill's underlying PO, so receiving and outstanding balances read both.
export function paymentAllocations(doc) {
  if (Array.isArray(doc.result?.allocations)) return doc.result.allocations;
  return doc.data?.po ? [{ reference: doc.data.po, kind: 'Order', po: doc.data.po, amount: Number(doc.result?.amount ?? doc.data.amount ?? 0) }] : [];
}

export const allocatedToOrder = (docs, id) => cents(docs.reduce((sum, doc) => sum + paymentAllocations(doc)
  .filter(row => row.po === id).reduce((value, row) => value + row.amount, 0), 0));

export function orderPaymentSummary(order, docs, orderTotal=Number(order.result.value)||0) {
  // An advice of any site may pay this order: one advice can pay a vendor's items at several sites.
  const advices=docs.filter(doc=>doc.type==='E3'&&active(doc)&&paymentAllocations(doc).some(row=>row.po===order.id));
  const paid=allocatedToOrder(advices.filter(doc=>doc.status==='Posted'),order.id);
  const pending=allocatedToOrder(advices.filter(doc=>doc.status!=='Posted'),order.id);
  return {paid,pending,balance:cents(Math.max(0,orderTotal-paid-pending)),
    advices:advices.map(doc=>({id:doc.id,number:doc.number,day:doc.day,status:doc.status,amount:allocatedToOrder([doc],order.id),
      utr:doc.result.utr,paymentDate:doc.result.paymentDate}))};
}

// The sites an advice pays at: its own, and those of the references chosen on it (one vendor, any of its sites).
export function adviceSites(doc, rows) {
  let chosen = doc.data?.references;
  if (typeof chosen === 'string') { try { chosen = JSON.parse(chosen); } catch { chosen = []; } }
  const ids = new Set([...(Array.isArray(chosen) ? chosen : []).map(row => row?.reference), ...(doc.result?.allocations ?? []).map(row => row.reference)]);
  return new Set([doc.site, ...rows.filter(row => ids.has(row.id)).map(row => row.site)]);
}

// The same party written with other case, spacing or punctuation.
const fold = name => String(name ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
const same = (a, b) => Boolean(fold(a)) && fold(a) === fold(b);

export function paymentReferences(doc, rows, sites = adviceSites(doc, rows)) {
  const posted = rows.filter(row => sites.has(row.site) && row.status === 'Posted' && row.day <= doc.day);
  const orders = new Map(posted.filter(row => row.type === 'E2').map(row => [row.id, row]));
  const receipts = new Map(posted.filter(row => row.type === 'E7').map(row => [row.id, row]));
  // What is already paid or in an open advice counts whichever site the advice is filed under.
  const ledger = rows.filter(row => row.type === 'E3' && row.id !== doc.id && active(row))
    .flatMap(row => paymentAllocations(row).map(allocation => ({ ...allocation, paid: row.status === 'Posted' })));
  const total = (match, paid) => cents(ledger.filter(row => row.paid === paid && match(row)).reduce((sum, row) => sum + row.amount, 0));
  // A bill's purchase order may be filed under another site (a diverted or HO-raised order): find it among every posted order.
  const anyOrder = new Map(rows.filter(row => row.type === 'E2' && row.status === 'Posted').map(row => [row.id, row]));
  const orderRow = row => {
    const paid = total(item => item.po === row.id, true), reserved = total(item => item.po === row.id, false);
    // The PO's basic value (basic rate less discount × litres, without excise and VAT): the suggested Basic amount for TDS on
    // an advance. The basic row is found however it is labelled, and a PO with footer duties uses its typed rate.
    const basicRate = Number(orderBasicRate(row)), litres = Number(row.result?.litres ?? row.data?.litres);
    return { id: row.id, kind: 'Order', module: 'Purchase order', number: row.number, entryNumber: row.number, poNumber: row.number, day: row.day, po: row.id, site: row.site,
      ...(basicRate > 0 && litres > 0 ? { basic: cents(basicRate * litres) } : {}),
      supplier: row.data.supplier, total: Number(row.result.value), vat: Number(row.result.vat ?? 0), paid, reserved,
      balance: cents(Math.max(0, Number(row.result.value) - paid - reserved)) };
  };
  const orderRows = [...orders.values()].map(orderRow);
  const orderBalances = new Map(orderRows.map(row => [row.id, row.balance]));
  const orderBalance = id => { if (!orderBalances.has(id)) orderBalances.set(id, anyOrder.has(id) ? orderRow(anyOrder.get(id)).balance : Infinity); return orderBalances.get(id); };
  const bills = posted.filter(row => row.type === 'E8').flatMap(row => {
    const receipt = receipts.get(row.data.grn), order = anyOrder.get(receipt?.data.po);
    if (!receipt || (receipt.data.po && !order)) return [];
    const own = row.result.supplier ?? row.data.party ?? receipt.result?.supplier ?? receipt.data?.supplier, supplier = order && same(own, order.data.supplier) ? order.data.supplier : own;
    // A bill passed on the Purchase Bill & Pass form is payable at its P.B. amount, which already holds its duty and VAT.
    const passed = Number.isFinite(row.result.payable);
    if (!supplier || !Number.isFinite(row.result.amount) || (!passed && !Number.isFinite(Number(row.data.vat)))) return [];
    if (order && !same(supplier, order.data.supplier)) return [];
    // The approved match stores the accepted value before VAT. Recorded credit
    // notes reduce the amount still payable, using the source's saved values.
    // A passed bill's TDS was taken when it was passed, on its basic value: what is left to pay the vendor is the P.B.
    // amount less that TDS (bill ₹1,30,000, TDS ₹100 on basic ₹1,00,000 → ₹1,29,900).
    const billTds = passed ? cents(Number(row.result.tds ?? 0)) : 0;
    const gross = passed ? cents(Number.isFinite(Number(row.result.netBalance)) ? Number(row.result.netBalance) : row.result.payable - billTds) : cents(row.result.amount * (1 + Number(row.data.vat) / 100));
    const amount = cents(Math.max(0, gross - Number(row.result.creditReceived ?? 0)));
    return [{ id: row.id, kind: 'Bill', module: 'Purchase bill', number: row.data.bill || row.number, entryNumber: row.number, poNumber: order?.number ?? '', site: row.site,
      ...(passed ? { billAmount: cents(row.result.payable), basic: cents(Number(row.result.tdsOn ?? row.result.materialTotal ?? 0)), billTds } : {}),
      day: row.data.billDate || row.day, po: order?.id ?? null, receipt: receipt.id, supplier, total: amount, vat: Number(row.data.vat ?? 0),
      paid: total(item => item.reference === row.id, true), reserved: total(item => item.reference === row.id, false) }];
  }).sort((first, second) => first.day.localeCompare(second.day) || first.id.localeCompare(second.id));
  // Apply earlier PO advances to its oldest bills first. An advance must never
  // appear available to pay again simply because its bill has now arrived.
  for (const order of new Set([...orderRows.map(row => row.id), ...bills.map(row => row.po).filter(Boolean)].map(String))) {
    let paid = total(item => item.kind === 'Order' && item.po === order, true);
    let reserved = total(item => item.kind === 'Order' && item.po === order, false);
    for (const bill of bills.filter(row => row.po === order)) {
      const againstPaid = Math.min(paid, Math.max(0, bill.total - bill.paid - bill.reserved));
      bill.paid = cents(bill.paid + againstPaid); paid = cents(paid - againstPaid);
      const againstReserved = Math.min(reserved, Math.max(0, bill.total - bill.paid - bill.reserved));
      bill.reserved = cents(bill.reserved + againstReserved); reserved = cents(reserved - againstReserved);
    }
  }
  return [...orderRows, ...bills.map(row => ({ ...row,
    balance: cents(Math.max(0, Math.min(row.total - row.paid - row.reserved, row.po ? orderBalance(row.po) : Infinity))),
    ...(row.po && !orders.has(row.po) ? { poBalance: orderBalance(row.po) } : {}),
  }))];
}

export function resolvePaymentReferences(doc, rows, references) {
  if (!Array.isArray(references) || !references.length || references.length > 50) throw Error('Select between 1 and 50 bill or purchase order references.');
  const available = paymentReferences(doc, rows), byId = new Map(available.map(row => [row.id, row]));
  if (new Set(references.map(row => row?.kind)).size > 1) throw Error('One payment advice pays bills or purchase orders, not both. Remove the ' + (references[0].kind === 'Bill' ? 'purchase orders' : 'bills') + ' and make a separate advice for them.');
  const seen = new Set(), allocations = [], sources = new Set();
  let supplier, amount = 0, beforeVat = 0;
  for (const selected of references) {
    const source = byId.get(selected.reference), value = Number(selected.amount);
    if (!source || selected.kind !== source.kind) throw Error('Choose a posted bill or purchase order for this site and date.');
    if (seen.has(source.id)) throw Error('A reference can appear only once.');
    if (supplier && supplier !== source.supplier) throw Error('Every reference must belong to the same party: this advice is for ' + supplier + '. Make a separate advice for ' + source.supplier + '.');
    if (!Number.isFinite(value) || value <= 0 || Math.abs(value - cents(value)) > 1e-7 || value > source.balance) {
      throw Error('Selected amount exceeds the available balance, or is invalid, for ' + source.number + '.');
    }
    supplier = source.supplier; seen.add(source.id); amount += value;
    beforeVat += value / (1 + source.vat / 100);
    allocations.push({ reference: source.id, kind: source.kind, po: source.po, number: source.number, day: source.day, site: source.site, amount: cents(value) });
    sources.add(source.id); if (source.po) sources.add(source.po); if (source.receipt) sources.add(source.receipt);
  }
  for (const id of new Set(allocations.map(row => row.po).filter(Boolean))) {
    const chosen = cents(allocations.filter(row => row.po === id).reduce((sum, row) => sum + row.amount, 0));
    const unpaid = byId.get(id)?.balance ?? Math.min(...allocations.filter(row => row.po === id).map(row => byId.get(row.reference)?.poBalance ?? Infinity));
    if (chosen > unpaid) throw Error('Combined bill and order allocations exceed the unpaid PO balance.');
  }
  return { supplier, amount: cents(amount), valueBeforeVat: cents(beforeVat), allocations, sources: [...sources] };
}
