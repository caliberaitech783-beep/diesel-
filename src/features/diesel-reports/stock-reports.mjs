// Reports on stock: loss in transit, the daily summary, stock and room in each storage, transfers, and adjustments.
import { days, gone, group, listOf, no, num, r2, shiftDay, siteName, sum, within } from './report-sources.mjs';

const place = (source, move) => source.storages.find(row => row.site === move.site && row.code === move.storage);
const nameAt = (source, move) => place(source, move)?.loc ?? source.storages.find(row => row.site === move.site)?.loc ?? move.site;
const storageName = row => row.code + (row.name ? ' - ' + row.name : '');
const daily = (issued, to) => { const from = shiftDay(to, -6); return issued.filter(move => move.date >= from && move.date <= to).reduce((total, move) => total + Math.abs(move.qty), 0) / 7; };
const left = (stock, average) => average > 0 ? Math.round(Math.max(0, stock) / average * 10) / 10 : null;

export const stockReports = [
  { id: 'daily-summary', name: 'Daily Diesel Summary', area: 'control', range: 'day',
    about: 'Site by site: opening, received, issued, transferred, adjusted, closing and days of stock.',
    filters: ['site'], columns: [{ key: 'site', label: 'Site' }, { key: 'opening', label: 'Opening (L)', type: 'n' }, { key: 'received', label: 'Received (L)', type: 'n' }, { key: 'issued', label: 'Issued (L)', type: 'n' }, { key: 'transfer', label: 'Transfer in − out (L)', type: 'n' }, { key: 'adjusted', label: 'Adjustment (L)', type: 'n' },
      { key: 'closing', label: 'Closing (L)', type: 'n' }, { key: 'average', label: 'Avg issue / day (L)', type: 'n' }, { key: 'stockDays', label: 'Days of stock', type: 'n1' }, { key: 'waiting', label: 'Approvals waiting', type: 'n' }, { key: 'note', label: 'Note', flag: true }],
    totals: ['opening', 'received', 'issued', 'transfer', 'adjusted', 'closing', 'average', 'waiting'], note: 'Days of stock is the closing stock divided by the average daily issue of the last 7 days. Stock from the old software counts as opening.',
    cards: rows => [['Closing stock', sum(rows, 'closing'), 'L'], ['Received', sum(rows, 'received'), 'L'], ['Issued', sum(rows, 'issued'), 'L'], ['Sites under 2 days of stock', rows.filter(row => row.note === 'Under 2 days').length]],
    build(source, f) {
      const to = f.to || source.today, from = f.from || to;
      const waiting = group(['E1', 'E2', 'E3', 'E7'].flatMap(type => source.of(type)).filter(doc => doc.status === 'Awaiting approval' || (doc.type === 'E1' && doc.status === 'Saved')), doc => siteName(doc.site));
      return [...group(source.movements.filter(move => move.date <= to), move => nameAt(source, move)).entries()].map(([site, moves]) => {
        const before = moves.filter(move => move.date < from || move.type === 'Opening'), now = moves.filter(move => move.date >= from && move.type !== 'Opening');
        const of = test => r2(sum(now.filter(move => test.test(move.type)), 'qty')), opening = r2(sum(before, 'qty')), closing = r2(sum(moves, 'qty')), average = r2(daily(moves.filter(move => /^(Diesel|Chargeable) Issue$/.test(move.type)), to)), stockDays = left(closing, average);
        return { site, opening, received: of(/^GRN$/), issued: Math.abs(of(/^(Diesel|Chargeable) Issue$/)), transfer: of(/Transfer/), adjusted: of(/Journal/), closing, average, stockDays, waiting: waiting.get(site)?.length ?? 0,
          note: closing < 0 ? 'Stock below zero' : stockDays !== null && stockDays < 2 ? 'Under 2 days' : '' };
      }).sort((a, b) => a.site.localeCompare(b.site));
    } },
  { id: 'storage-stock', name: 'Storage Stock & Capacity', area: 'stock', range: 'asOn',
    about: 'Each tank and bowser: stock, capacity, how full it is, room to receive and days of stock.',
    filters: ['site', 'kind', 'storage'], columns: [{ key: 'site', label: 'Site' }, { key: 'storage', label: 'Storage' }, { key: 'kind', label: 'Type' }, { key: 'capacity', label: 'Capacity (L)', type: 'n' }, { key: 'stock', label: 'Stock (L)', type: 'n' }, { key: 'fill', label: 'Full %', type: 'n1' }, { key: 'room', label: 'Room (L)', type: 'n' },
      { key: 'average', label: 'Avg issue / day (L)', type: 'n' }, { key: 'stockDays', label: 'Days of stock', type: 'n1' }, { key: 'value', label: 'Stock value (₹)', type: 'n2' }, { key: 'lastIn', label: 'Last receipt', type: 'date' }, { key: 'lastOut', label: 'Last issue', type: 'date' }, { key: 'note', label: 'Note', flag: true }],
    totals: ['capacity', 'stock', 'room', 'value'], cards: rows => [['Total stock', sum(rows, 'stock'), 'L'], ['Room to receive', sum(rows, 'room'), 'L'], ['Storages', rows.length], ['To check', rows.filter(row => row.note).length]],
    build(source, f) {
      const to = f.to || source.today, moves = group(source.movements.filter(move => move.date <= to), move => move.site + '\u0000' + move.storage);
      return source.storages.map(row => {
        const mine = moves.get(row.site + '\u0000' + row.code) ?? [], stock = r2(sum(mine, 'qty')), issued = mine.filter(move => /^(Diesel|Chargeable) Issue$/.test(move.type)), average = r2(daily(issued, to)), fill = row.capacity ? Math.round(stock / row.capacity * 1000) / 10 : null;
        const lastOf = list => list.reduce((last, move) => move.date > last ? move.date : last, '');
        return { site: row.loc, storage: storageName(row), kind: row.kind, capacity: row.capacity || null, stock, fill, room: row.capacity ? Math.max(0, r2(row.capacity - stock)) : null, average, stockDays: left(stock, average), value: r2(sum(mine, 'value')),
          lastIn: lastOf(mine.filter(move => move.qty > 0)), lastOut: lastOf(issued),
          note: stock < 0 ? 'Stock below zero' : row.capacity && stock > row.capacity ? 'More than its capacity' : mine.length && row.min && stock < row.min ? 'Below minimum ' + row.min + ' L' : fill !== null && mine.length && fill < 20 ? 'Under 20 %' : '' };
      });
    } },
  { id: 'transit-loss', name: 'Transit Loss / Shortage', area: 'stock', range: 'month',
    about: 'Invoice quantity against quantity received on each GRN, checked with the PO tolerance and the debit note.',
    filters: ['site', 'supplier', 'transporter', 'tanker'], columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'number', label: 'GRN No', type: 'doc', id: 'id' }, { key: 'site', label: 'Site' }, { key: 'materialIn', label: 'Material In No' }, { key: 'invoice', label: 'Invoice No' }, { key: 'supplier', label: 'Supplier' }, { key: 'transporter', label: 'Transporter' }, { key: 'tanker', label: 'Tanker' },
      { key: 'invoiced', label: 'Invoice (L)', type: 'n' }, { key: 'received', label: 'Received (L)', type: 'n' }, { key: 'short', label: 'Short (L)', type: 'n' }, { key: 'shortPercent', label: 'Short %', type: 'n2' }, { key: 'tolerance', label: 'Tolerance %', type: 'n2' }, { key: 'value', label: 'Value of short (₹)', type: 'n2' }, { key: 'debit', label: 'Debit note / deduction' }, { key: 'note', label: 'Note', flag: true }],
    totals: ['invoiced', 'received', 'short', 'value'], cards: rows => [['Loads', rows.length], ['Total short', sum(rows, 'short'), 'L'], ['Value of short', sum(rows, 'value'), '₹'], ['Over tolerance, no debit', rows.filter(row => row.note).length]],
    build(source, f) {
      const notes = new Map(), tag = (key, text) => { if (key) notes.set(key, [...(notes.get(key) ?? []), text]); };
      for (const doc of source.all('E23')) if (doc.status === 'Posted') tag(String(doc.data.refNo ?? ''), no(doc));
      for (const doc of source.all('E9')) if (doc.status === 'Posted') for (const trip of listOf(doc.result?.trips)) if (num(trip.shortageDed ?? trip.dedQty) > 0) tag(String(trip.grnNo ?? ''), no(doc));
      return source.of('E7').filter(doc => doc.status === 'Posted' && within(doc.day, f)).map(doc => {
        const d = doc.data, r = doc.result ?? {}, po = source.byId.get(d.po), invoiced = num(r.invoiceLitres), received = num(r.received ?? r.accepted), short = Math.max(0, r2(invoiced - received)), percent = invoiced ? r2(short / invoiced * 100) : 0;
        const limit = po?.data?.tolerance ?? po?.result?.transitTolerance, debit = (notes.get(no(doc)) ?? notes.get(String(doc.number)) ?? []).join(', ');
        return { id: doc.id, date: doc.day, number: no(doc), site: siteName(doc.site), materialIn: d.materialIn ?? '', invoice: d.refDocNo ?? r.invoice ?? '', supplier: d.supplier ?? r.supplier ?? '', transporter: d.transporter ?? '', tanker: r.vehicle ?? d.vehicleNo ?? '', invoiced, received, short, shortPercent: percent,
          tolerance: limit === undefined ? null : num(limit), value: r2(short * num(r.landedRate ?? num(r.landed) / 1000)), debit, note: short > 0 && percent > num(limit) && !debit ? 'Over tolerance, no debit note' : '' };
      }).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    } },
  { id: 'transfer-reconciliation', name: 'Transfer Reconciliation', area: 'stock', range: 'month',
    about: 'Inter Unit and Internal Transfers: litres sent, received, still on the way, and differences.',
    filters: ['site', 'kind', 'fromPlace', 'toPlace', 'status'], columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'number', label: 'Transfer No', type: 'doc', id: 'id' }, { key: 'kind', label: 'Type' }, { key: 'fromPlace', label: 'From' }, { key: 'toPlace', label: 'To' }, { key: 'sent', label: 'Sent (L)', type: 'n' }, { key: 'received', label: 'Received (L)', type: 'n' }, { key: 'difference', label: 'Difference (L)', type: 'n' },
      { key: 'receivedOn', label: 'Received on', type: 'date' }, { key: 'transit', label: 'Days', type: 'n' }, { key: 'status', label: 'Status' }, { key: 'note', label: 'Note', flag: true }],
    totals: ['sent', 'received', 'difference'], cards: rows => [['Transfers', rows.length], ['Litres sent', sum(rows, 'sent'), 'L'], ['On the way', rows.filter(row => row.status === 'On the way').length], ['With a difference', rows.filter(row => num(row.difference)).length]],
    build(source, f) {
      const between = source.all('E19').filter(doc => !gone(doc.status) && [doc.site, doc.data?.toSite, doc.data?.fromSite].some(site => site && source.open(site))).map(doc => {
        const d = doc.data, sent = doc.result?.dispatch?.decision === 'approve' ? doc.result.dispatch : null, got = doc.status === 'Posted' ? doc.result?.receipt : null, received = got ? num(got.qty ?? sum(listOf(got.allocations), 'litres')) : null;
        const status = got ? 'Received' : sent ? 'On the way' : 'Requested', transit = sent ? Math.max(0, days(sent.date, got?.day ?? source.today)) : null;
        return { id: doc.id, date: sent?.date ?? doc.day, number: no(doc), kind: 'Inter Unit Transfer', site: [d.toSite, d.fromSite].filter(Boolean).map(siteName), fromPlace: d.toSite ?? '', toPlace: d.fromSite ?? '', sent: sent ? num(sent.qty) : null, received, difference: got && sent ? r2(received - num(sent.qty)) : null, receivedOn: got?.day ?? '', transit, status,
          note: status === 'On the way' && transit > 2 ? 'On the way over 2 days' : got && received < num(sent?.qty) ? 'Received short' : '' };
      });
      const inside = source.of('E20').filter(doc => doc.status === 'Posted').map(doc => ({ id: doc.id, date: doc.day, number: no(doc), kind: 'Internal Transfer', site: siteName(doc.data.place || doc.site), fromPlace: (doc.data.place ?? '') + ' · ' + (doc.data.fromStorage ?? ''), toPlace: listOf(doc.data.transfers).map(row => row.to).join(', '),
        sent: num(doc.result?.litres), received: num(doc.result?.litres), difference: 0, receivedOn: doc.day, transit: 0, status: 'Received', note: '' }));
      return [...between, ...inside].filter(row => within(row.date, f)).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    } },
  { id: 'adjustments', name: 'Stock Adjustments & Debit Notes', area: 'control', range: 'month',
    about: 'Every Stock Journal increase or decrease and every debit note, with its reason and attachment.',
    filters: ['site', 'kind', 'party'], columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'number', label: 'Document No', type: 'doc', id: 'id' }, { key: 'site', label: 'Site' }, { key: 'kind', label: 'Type' }, { key: 'party', label: 'Storage / party' }, { key: 'litres', label: 'Litres', type: 'n' }, { key: 'value', label: 'Value (₹)', type: 'n2' }, { key: 'reason', label: 'Reason' }, { key: 'attached', label: 'Attachment' }, { key: 'by', label: 'Made by' }, { key: 'note', label: 'Note', flag: true }],
    totals: ['litres', 'value'], cards: rows => [['Stock Journals', rows.filter(row => row.kind !== 'Debit note').length], ['Net adjustment', sum(rows, 'litres'), 'L'], ['Debit notes', rows.filter(row => row.kind === 'Debit note').length], ['Debit note value', sum(rows.filter(row => row.kind === 'Debit note'), 'value'), '₹']],
    build(source, f) {
      const files = d => Object.values(d).filter(value => Array.isArray(value) && value.some(file => file?.name && file?.id)).flat().length;
      const row = (doc, extra) => { const count = files(doc.data); return { id: doc.id, date: doc.day, number: no(doc), site: siteName(doc.site), by: doc.createdBy ?? '', attached: count ? count + ' file' + (count === 1 ? '' : 's') : 'None', ...extra }; };
      const journals = source.of('E22').filter(doc => doc.status === 'Posted').map(doc => { const sign = doc.result?.adjustment === 'Increase' ? 1 : -1, made = row(doc, { kind: 'Stock ' + (sign > 0 ? 'increase' : 'decrease'), party: listOf(doc.result?.allocations).map(item => item.storage).join(', '),
        litres: sign * num(doc.result?.litres), value: sign * num(doc.result?.amount), reason: doc.data.reason ?? doc.data.remarks ?? '' }); return { ...made, note: made.attached === 'None' ? 'No attachment' : '' }; });
      const notes = source.of('E23').filter(doc => doc.status === 'Posted').map(doc => row(doc, { kind: 'Debit note', party: doc.data.party ?? '', litres: null, value: num(doc.result?.amount), reason: [doc.data.reason, doc.data.refNo].filter(Boolean).join(' · '), note: '' }));
      return [...journals, ...notes].filter(item => within(item.date, f)).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    } },
];
