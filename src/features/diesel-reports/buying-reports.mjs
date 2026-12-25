// Reports on buying: each indent followed to payment, each order against its receipts, bills and payments, and the rates.
import { allocatedToOrder, paymentAllocations } from '../payment-advice/payment-references.mjs';
import { days, gone, group, no, num, r2, siteName, sum, within } from './report-sources.mjs';

// The documents made from each purchase order.
export function orderChain(source) {
  const live = type => source.all(type).filter(doc => !gone(doc.status));
  const receipts = group(live('E7'), doc => doc.data.po), inward = group(live('E18'), doc => doc.result?.orderId), bills = group(live('E8'), doc => doc.data.grn), advices = live('E3');
  const paidBy = new Map(); for (const doc of advices) for (const id of new Set(paymentAllocations(doc).map(row => row.po))) paidBy.set(id, [...(paidBy.get(id) ?? []), doc]);
  return po => { const grns = receipts.get(po.id) ?? []; return { gate: inward.get(po.id) ?? [], grns, bills: grns.flatMap(grn => bills.get(grn.id) ?? []), advices: paidBy.get(po.id) ?? [] }; };
}
const first = list => list.reduce((day, doc) => !day || doc.day < day ? doc.day : day, '');
const billValue = bill => num(bill.result?.pbAmount ?? bill.result?.amount);
export const buyingReports = [
  { id: 'indent-tracker', name: 'Indent-to-Payment Tracker', area: 'buy', range: 'month',
    about: 'Each indent followed through PO, gate entry, GRN, bill and payment, and where it is waiting now.',
    filters: ['site', 'supplier', 'stage', 'by'], columns: [{ key: 'date', label: 'Indent date', type: 'date' }, { key: 'number', label: 'Indent No', type: 'doc', id: 'id' }, { key: 'site', label: 'Site' }, { key: 'by', label: 'Raised by' }, { key: 'litres', label: 'Litres', type: 'n' }, { key: 'order', label: 'PO No', type: 'doc', id: 'orderId' }, { key: 'supplier', label: 'Supplier' },
      { key: 'orderDay', label: 'PO date', type: 'date' }, { key: 'gateDay', label: 'Material In', type: 'date' }, { key: 'grnDay', label: 'GRN', type: 'date' }, { key: 'billDay', label: 'Bill passed', type: 'date' }, { key: 'paidDay', label: 'Paid on', type: 'date' }, { key: 'stage', label: 'Waiting for' }, { key: 'waited', label: 'Days waiting', type: 'n' }, { key: 'note', label: 'Note', flag: true }],
    totals: [], note: 'One line for each purchase order of an indent. An advance paid before the diesel came does not hold the later steps.',
    cards: rows => [['Lines', rows.length], ['Open', rows.filter(row => !['Complete', 'Indent closed'].includes(row.stage)).length], ['Waiting over 3 days', rows.filter(row => row.note).length], ['Complete', rows.filter(row => row.stage === 'Complete').length]],
    build(source, f) {
      const chain = orderChain(source), orders = group(source.all('E2').filter(doc => !gone(doc.status) && !doc.data?.amendOf), doc => doc.data.indent);
      return source.of('E1').filter(doc => ['Saved', 'Posted', 'Awaiting approval'].includes(doc.status) && within(doc.day, f)).flatMap(doc => (orders.get(doc.id) ?? [null]).map(po => {
        const c = po ? chain(po) : { gate: [], grns: [], bills: [], advices: [] }, value = num(po?.result?.value), paid = c.advices.filter(row => row.status === 'Posted'), paidAll = po && value > 0 && allocatedToOrder(paid, po.id) >= value - 1;
        const settled = paidAll || (c.bills.length > 0 && c.bills.every(bill => sum(paid.flatMap(paymentAllocations).filter(row => row.reference === bill.id), 'amount') >= num(bill.result?.netBalance ?? bill.result?.amount) - 1));
        const paidDay = paid.map(row => row.result?.paymentDate ?? row.day).sort().at(-1) ?? '';
        const [stage, since] = doc.status !== 'Posted' ? ['Indent approval', doc.day] : !po ? doc.closed ? ['Indent closed', ''] : ['Purchase order', doc.day] : po.status !== 'Posted' ? ['PO approval', po.day] : !c.gate.length && !c.grns.length ? ['Material In', po.day]
          : !c.grns.length ? ['GRN', first(c.gate)] : !c.bills.some(row => row.status === 'Posted') ? ['Purchase bill', first(c.grns)] : !settled ? [c.advices.some(row => row.status !== 'Posted') ? 'Payment approval / Treasury' : 'Payment advice', first(c.bills)] : ['Complete', ''];
        const waited = since ? Math.max(0, days(since, source.today)) : null;
        return { id: doc.id, date: doc.day, number: no(doc), site: siteName(doc.site), by: doc.requester?.name ?? doc.createdBy ?? '', litres: num(po ? po.result?.litres : doc.result?.litres), order: no(po), orderId: po?.id ?? '', supplier: po?.data?.supplier ?? '', orderDay: po?.day ?? '', gateDay: first(c.gate), grnDay: first(c.grns), billDay: first(c.bills), paidDay: stage === 'Complete' ? paidDay : '', stage, waited, note: waited > 3 ? 'Waiting over 3 days' : '' };
      })).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    } },
  { id: 'po-reconciliation', name: 'PO vs GRN vs Bill Reconciliation', area: 'buy', range: 'month',
    about: 'Ordered, received, billed and paid for each purchase order, with balances and mismatches.',
    filters: ['site', 'supplier', 'status'], columns: [{ key: 'date', label: 'PO date', type: 'date' }, { key: 'number', label: 'PO No', type: 'doc', id: 'id' }, { key: 'site', label: 'Site' }, { key: 'supplier', label: 'Supplier' }, { key: 'ordered', label: 'Ordered (L)', type: 'n' }, { key: 'received', label: 'Received (L)', type: 'n' }, { key: 'balance', label: 'To receive (L)', type: 'n' },
      { key: 'value', label: 'PO value (₹)', type: 'n2' }, { key: 'billed', label: 'Billed (₹)', type: 'n2' }, { key: 'paid', label: 'Paid (₹)', type: 'n2' }, { key: 'unbilled', label: 'GRNs not billed', type: 'n' }, { key: 'status', label: 'Status' }, { key: 'note', label: 'Note', flag: true }],
    totals: ['ordered', 'received', 'balance', 'value', 'billed', 'paid', 'unbilled'], cards: rows => [['Purchase orders', rows.length], ['To receive', sum(rows, 'balance'), 'L'], ['GRNs not billed', sum(rows, 'unbilled')], ['Mismatches', rows.filter(row => row.note).length]],
    build(source, f) {
      const chain = orderChain(source);
      return source.of('E2').filter(doc => doc.status === 'Posted' && !doc.data?.amendOf && within(doc.day, f)).map(doc => {
        const c = chain(doc), grns = c.grns.filter(row => row.status === 'Posted'), bills = c.bills.filter(row => row.status === 'Posted'), billedGrns = new Set(bills.map(row => row.data.grn)), open = grns.filter(row => !billedGrns.has(row.id));
        const ordered = num(doc.result?.litres), received = r2(sum(grns, row => row.result?.received ?? row.result?.accepted)), value = num(doc.result?.value), billed = r2(sum(bills, billValue)), paid = r2(allocatedToOrder(c.advices.filter(row => row.status === 'Posted'), doc.id)), old = open.filter(row => days(row.day, source.today) > 7).length;
        const note = [received > ordered + 1 ? 'Received more than ordered' : '', billed > value + 1 ? 'Billed more than the PO' : '', paid > value + 1 ? 'Paid more than the PO' : '', old ? 'GRN not billed for over 7 days' : ''].filter(Boolean).join(' · ');
        return { id: doc.id, date: doc.day, number: no(doc), site: siteName(doc.site), supplier: doc.data.supplier ?? '', ordered, received, balance: received >= ordered * 0.98 ? 0 : r2(ordered - received), value, billed, paid, unbilled: open.length,
          status: received < ordered * 0.98 ? 'To receive' : open.length ? 'To bill' : paid < Math.min(value, billed) * 0.99 - 1 ? 'To pay' : 'Complete', note };
      }).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    } },
  { id: 'rate-trend', name: 'Rate Trend & Supplier Comparison', area: 'buy', range: 'year',
    about: 'Rate Master rates by location, supplier and depot, the change each time, and the cheapest now.',
    filters: ['location', 'supplier', 'depot'], columns: [{ key: 'date', label: 'Effective from', type: 'date' }, { key: 'until', label: 'Effective to', type: 'date' }, { key: 'location', label: 'Location' }, { key: 'supplier', label: 'Supplier' }, { key: 'depot', label: 'Depot' }, { key: 'basic', label: 'Basic', type: 'n5' }, { key: 'discount', label: 'Discount', type: 'n5' }, { key: 'landed', label: 'Landed rate', type: 'n5' }, { key: 'freight', label: 'Freight', type: 'n5' }, { key: 'net', label: 'Net landed cost', type: 'n5' }, { key: 'change', label: 'Change', type: 'n5' }, { key: 'cheapest', label: 'Cheapest now' }],
    totals: [], note: 'Rates are ₹ per litre from the Rate Master. Change is against the same supplier, depot and location’s earlier rate. Cheapest now compares the rates in force today for the location.',
    cards: rows => [['Rates', rows.length], ['Suppliers', new Set(rows.map(row => row.supplier)).size], ['Went up', rows.filter(row => row.change > 0).length], ['Came down', rows.filter(row => row.change < 0).length]],
    build(source, f) {
      const cost = row => row.net ?? row.gross ?? row.diesel, out = [];
      for (const list of group(source.rates, row => [row.location, row.supplier, row.depot].join('\u0000')).values()) { let was = null;
        for (const row of list.toSorted((a, b) => a.from.localeCompare(b.from))) { const net = cost(row); out.push({ date: row.from, until: row.to, location: row.location, supplier: row.supplier, depot: row.depot, basic: row.basic ?? null, discount: row.discount ?? null, landed: row.diesel ?? null, freight: row.freight ?? null, net, change: was === null ? null : Math.round((net - was) * 1e5) / 1e5, cheapest: '', now: row.from <= source.today && (!row.to || row.to >= source.today) }); was = net; } }
      for (const list of group(out.filter(row => row.now), row => row.location).values()) { const low = Math.min(...list.map(row => row.net)); for (const row of list) if (row.net === low) row.cheapest = 'Cheapest'; }
      return out.filter(row => within(row.date, f) || (row.now && !f.to)).map(({ now, ...row }) => row).sort((a, b) => b.date.localeCompare(a.date) || a.location.localeCompare(b.location) || a.net - b.net);
    } },
];
