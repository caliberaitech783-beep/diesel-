// Reports for Accounts and control: what is owed to each party, freight, TDS, and how long approvals take.
import { days, gone, group, istDay, listOf, no, num, partyKey, r2, siteName, sum, vendor, within } from './report-sources.mjs';

const freightParty = doc => doc.data?.party ?? doc.result?.party ?? '';
const kindName = { E1: 'Diesel indent', E2: 'Purchase order', E3: 'Payment advice', E7: 'GRN', E19: 'Inter Unit Transfer' };
export const accountReports = [
  { id: 'supplier-outstanding', name: 'Supplier Outstanding & Ageing', area: 'accounts', range: 'asOn',
    about: 'What is owed to each supplier and transporter: billed, paid, debit notes and balance, by age.',
    filters: ['party', 'kind'], columns: [{ key: 'party', label: 'Party' }, { key: 'kind', label: 'Type' }, { key: 'gstin', label: 'GSTIN' }, { key: 'billed', label: 'Bills (₹)', type: 'n2' }, { key: 'tds', label: 'TDS on bills (₹)', type: 'n2' }, { key: 'paid', label: 'Paid and advances (₹)', type: 'n2' }, { key: 'debit', label: 'Debit notes (₹)', type: 'n2' }, { key: 'balance', label: 'Balance to pay (₹)', type: 'n2' },
      { key: 'a15', label: '0–15 days', type: 'n2' }, { key: 'a30', label: '16–30 days', type: 'n2' }, { key: 'a45', label: '31–45 days', type: 'n2' }, { key: 'a99', label: 'Over 45 days', type: 'n2' }, { key: 'advance', label: 'Advance not billed (₹)', type: 'n2' }, { key: 'oldest', label: 'Oldest unpaid bill', type: 'date' }, { key: 'note', label: 'Note', flag: true }],
    totals: ['billed', 'tds', 'paid', 'debit', 'balance', 'a15', 'a30', 'a45', 'a99', 'advance'],
    note: 'From the purchase bills, freight bills, payment advices and debit notes in Diesel, not the opening balances of the old accounts. Payments settle the oldest bills first. Age is counted from the bill date.',
    cards: rows => [['To pay', sum(rows, 'balance'), '₹'], ['Over 30 days', sum(rows, 'a45') + sum(rows, 'a99'), '₹'], ['Advances not billed', sum(rows, 'advance'), '₹'], ['Parties', rows.length]],
    build(source, f) {
      const to = f.to || source.today, by = new Map(), at = name => { const key = partyKey(name); if (!by.has(key)) by.set(key, { party: String(name).trim(), bills: [], tds: 0, paid: 0, debit: 0, freight: false }); return by.get(key); };
      const posted = type => source.of(type).filter(doc => doc.status === 'Posted' && doc.day <= to);
      for (const doc of posted('E8')) { const r = doc.result ?? {}, name = r.supplier ?? doc.data.party; if (!name) continue; const p = at(name), gross = num(r.pbAmount ?? r.amount), tds = num(r.tds); p.bills.push({ day: doc.data.billDate || doc.day, gross, left: gross - tds }); p.tds += tds; }
      for (const doc of posted('E9')) { const r = doc.result ?? {}, name = freightParty(doc); if (!name) continue; const p = at(name), net = num(r.net), tds = num(r.tds); p.freight = true; p.bills.push({ day: doc.data.billDate || doc.day, gross: r2(net + tds), left: net }); p.tds += tds; }
      for (const doc of posted('E3')) { const name = doc.result?.supplier ?? doc.data.party ?? source.byId.get(doc.data.po)?.data?.supplier; if (name && (doc.result?.paymentDate ?? doc.day) <= to) at(name).paid += num(doc.result?.amount ?? doc.data.amount); }
      for (const doc of posted('E23')) if (doc.data.party) at(doc.data.party).debit += num(doc.result?.amount);
      return [...by.values()].map(p => {
        let credit = p.paid + p.debit; const age = [0, 0, 0, 0]; let oldest = '';
        for (const bill of p.bills.sort((a, b) => a.day.localeCompare(b.day))) { const settle = Math.min(credit, bill.left); credit -= settle; const left = bill.left - settle; if (left < 0.5) continue; oldest ||= bill.day; const old = days(bill.day, to); age[old <= 15 ? 0 : old <= 30 ? 1 : old <= 45 ? 2 : 3] += left; }
        return { party: p.party, kind: p.freight || vendor(p.party).vendorType === 'TRANSPORTER' ? 'Transporter' : 'Supplier', gstin: vendor(p.party).gstin ?? '', billed: r2(sum(p.bills, 'gross')), tds: r2(p.tds), paid: r2(p.paid), debit: r2(p.debit), balance: r2(sum(age, value => value)), a15: r2(age[0]), a30: r2(age[1]), a45: r2(age[2]), a99: r2(age[3]), advance: credit > 0.5 ? r2(credit) : 0, oldest, note: age[3] > 0 ? 'Over 45 days' : '' };
      }).sort((a, b) => b.balance - a.balance || b.advance - a.advance);
    } },
  { id: 'freight', name: 'Freight Report', area: 'accounts', range: 'month',
    about: 'Freight by transporter: trips, litres, freight per litre, shortage deducted and GRNs not yet billed.',
    filters: ['transporter'], columns: [{ key: 'transporter', label: 'Transporter' }, { key: 'trips', label: 'Trips billed', type: 'n' }, { key: 'litres', label: 'Litres carried', type: 'n' }, { key: 'freight', label: 'Freight (₹)', type: 'n2' }, { key: 'rate', label: '₹ per litre', type: 'n2' }, { key: 'short', label: 'Short (L)', type: 'n' }, { key: 'debit', label: 'Shortage deducted (₹)', type: 'n2' }, { key: 'gst', label: 'GST (₹)', type: 'n2' }, { key: 'tds', label: 'TDS (₹)', type: 'n2' }, { key: 'net', label: 'Net freight (₹)', type: 'n2' }, { key: 'pending', label: 'GRNs not billed', type: 'n' }, { key: 'pendingValue', label: 'Freight not billed (₹)', type: 'n2' }],
    totals: ['trips', 'litres', 'freight', 'short', 'debit', 'gst', 'tds', 'net', 'pending', 'pendingValue'], cards: rows => [['Trips billed', sum(rows, 'trips')], ['Net freight', sum(rows, 'net'), '₹'], ['Shortage deducted', sum(rows, 'debit'), '₹'], ['GRNs not billed', sum(rows, 'pending')]],
    build(source, f) {
      const billed = new Set(source.all('E9').filter(doc => !gone(doc.status)).flatMap(doc => [doc.data.grn, ...listOf(doc.data.trips).map(trip => trip.grn)])), by = new Map(), at = name => { const key = partyKey(name); if (!by.has(key)) by.set(key, { transporter: String(name).trim(), trips: 0, litres: 0, freight: 0, short: 0, debit: 0, gst: 0, tds: 0, net: 0, pending: 0, pendingValue: 0 }); return by.get(key); };
      for (const doc of source.of('E9')) { if (doc.status !== 'Posted' || !within(doc.day, f) || !freightParty(doc)) continue; const r = doc.result ?? {}, trips = listOf(r.trips), grn = source.byId.get(doc.data.grn)?.result, p = at(freightParty(doc));
        p.trips += trips.length || 1; p.litres += num(r.reachedQty ?? grn?.accepted); p.freight += num(r.freight); p.short += num(r.shortageQty ?? grn?.shortage); p.debit += num(r.debit); p.gst += num(r.gst); p.tds += num(r.tds); p.net += num(r.net); }
      for (const doc of source.of('E7')) if (doc.status === 'Posted' && within(doc.day, f) && num(doc.result?.freightCost) > 0 && doc.data.transporter && !billed.has(doc.id)) { const p = at(doc.data.transporter); p.pending++; p.pendingValue += num(doc.result.freightCost); }
      return [...by.values()].map(p => ({ ...Object.fromEntries(Object.entries(p).map(([key, value]) => [key, typeof value === 'number' ? r2(value) : value])), rate: p.litres ? r2(p.freight / p.litres) : null })).sort((a, b) => b.net - a.net || b.pendingValue - a.pendingValue);
    } },
  { id: 'tds-register', name: 'TDS Register', area: 'accounts', range: 'quarter',
    about: 'TDS deducted on payment advices, purchase bills and freight bills, by party and nature of payment.',
    filters: ['site', 'kind', 'party', 'nature'], columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'number', label: 'Document No', type: 'doc', id: 'id' }, { key: 'kind', label: 'Deducted on' }, { key: 'site', label: 'Site' }, { key: 'party', label: 'Party' }, { key: 'pan', label: 'PAN' }, { key: 'gstin', label: 'GSTIN' }, { key: 'nature', label: 'Nature of payment' }, { key: 'base', label: 'Base amount (₹)', type: 'n2' }, { key: 'percent', label: 'Rate %', type: 'n2' }, { key: 'tds', label: 'TDS (₹)', type: 'n2' }, { key: 'note', label: 'Note', flag: true }],
    totals: ['base', 'tds'], cards: rows => [['Documents', rows.length], ['TDS deducted', sum(rows, 'tds'), '₹'], ['Parties', new Set(rows.map(row => partyKey(row.party))).size], ['Without a PAN', rows.filter(row => row.note).length]],
    build(source, f) {
      const line = (doc, kind, party, base) => { const r = doc.result ?? {}, d = doc.data, who = vendor(party), tds = num(r.tds), pan = who.pan || r.pan || ''; return { id: doc.id, date: (kind === 'Payment advice' && r.paymentDate) || doc.day, number: no(doc), kind, site: siteName(doc.site), party: party ?? '', pan, gstin: who.gstin ?? '', nature: d.tdsNature ?? who.tdsNature ?? '', base: num(base), percent: num(r.tdsRate ?? d.tdsPercent ?? r.tdsPercent) || (num(base) ? r2(tds / num(base) * 100) : null), tds, note: pan ? '' : 'No PAN in the Account Master' }; };
      return [...source.of('E3').map(doc => [doc, 'Payment advice', doc.result?.supplier ?? doc.data.party ?? source.byId.get(doc.data.po)?.data?.supplier, doc.result?.tdsBase]), ...source.of('E8').map(doc => [doc, 'Purchase bill', doc.result?.supplier ?? doc.data.party, doc.result?.tdsOn]), ...source.of('E9').map(doc => [doc, 'Freight bill', freightParty(doc), doc.result?.tdsOn])]
        .filter(([doc]) => doc.status === 'Posted' && num(doc.result?.tds) > 0).map(args => line(...args)).filter(row => within(row.date, f)).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    } },
  { id: 'approval-time', name: 'Approval Turnaround', area: 'control', range: 'month',
    about: 'How long indents, purchase orders, payments and GRNs wait for approval, and who decided.',
    filters: ['kind', 'site', 'by', 'decision'], columns: [{ key: 'date', label: 'Sent on', type: 'date' }, { key: 'number', label: 'Document No', type: 'doc', id: 'id' }, { key: 'kind', label: 'Module' }, { key: 'site', label: 'Site' }, { key: 'maker', label: 'Made by' }, { key: 'by', label: 'Decided by' }, { key: 'decidedOn', label: 'Decided on', type: 'date' }, { key: 'hours', label: 'Hours', type: 'n1' }, { key: 'decision', label: 'Decision' }, { key: 'reason', label: 'Reason' }, { key: 'note', label: 'Note', flag: true }],
    totals: [], note: 'For a request still waiting, Hours is the time so far.',
    cards: rows => { const done = rows.filter(row => row.decision !== 'Waiting'); return [['Requests', rows.length], ['Average hours', done.length ? Math.round(sum(done, 'hours') / done.length * 10) / 10 : 0], ['Waiting now', rows.length - done.length], ['Declined', rows.filter(row => row.decision === 'Declined').length]]; },
    build(source, f) {
      return Object.keys(kindName).flatMap(type => source.of(type)).map(doc => [doc, source.approvalOf(doc)]).filter(([, request]) => request?.requested_at).map(([doc, request]) => {
        const end = request.status === 'pending' ? Date.now() : Date.parse(request.decided_at ?? ''), hours = Number.isFinite(end) ? Math.max(0, Math.round((end - Date.parse(request.requested_at)) / 36e4) / 10) : null, decision = { approved: 'Approved', declined: 'Declined', pending: 'Waiting' }[request.status] ?? request.status;
        return { id: doc.id, date: istDay(request.requested_at), number: no(doc), kind: kindName[doc.type], site: siteName(doc.site), maker: doc.createdBy ?? '', by: request.decided_by ?? '', decidedOn: istDay(request.decided_at), hours, decision, reason: request.reason ?? '', note: decision === 'Waiting' && hours > 24 ? 'Waiting over 24 hours' : '' };
      }).filter(row => within(row.date, f)).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    } },
];
