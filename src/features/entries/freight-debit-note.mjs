// The transporter's debit note of a passed Freight bill: what the freight advice recovers from the transporter —
// the diesel short beyond tolerance, the freight on the short quantity and the GST on it. It is made when the bill is
// passed, numbered as the transporter's freight voucher, kept as a PDF only, and mailed to the transporter's email in
// the Account Master. Until Diesel sends mail, the email is kept as a draft beside the bill.
import { masterRows } from './live-masters.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { rupeesInWords } from './assets/debit-note-figures.js';
import { gstModes } from './assets/freight-advice-figures.js';

const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const shown = day => String(day ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');
const rupees = value => '₹ ' + Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fold = name => String(name ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '');

// The language the debit note is written in. English for now; the note keeps it so a later version can pick another.
export const debitNoteLanguage = 'English';

// The transporter's email from the Account Master: the office email, else the work email.
export function transporterEmail(party, rows = masterRows('account-master')) {
  const row = rows.find(item => item.Status !== 'Inactive' && fold(item['A/C Name']) === fold(party));
  const email = [row?.['Office Email Id'], row?.['Work Email Id']].map(value => String(value ?? '').trim()).find(value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
  return email ?? '';
}

export function freightDebitNote(advice) {
  const d = advice.data ?? {}, r = advice.result ?? {}, party = r.party ?? d.party;
  const trips = Array.isArray(r.trips) ? r.trips : [];
  const lines = [];
  for (const trip of trips) {
    const grn = trip.grnNo || '', vehicle = trip.vehicle ? ' · ' + trip.vehicle : '';
    if (money(trip.shortageDed) > 0) lines.push({ description: 'Diesel shortage · GRN ' + grn + vehicle, qty: Number(trip.dedQty) || 0, unit: 'L', rate: Number(trip.dedRate) || 0, amount: money(trip.shortageDed) });
    if (money(trip.freightDed) > 0) lines.push({ description: 'Freight on short qty · GRN ' + grn + vehicle, qty: money((Number(trip.chalan) || 0) - (Number(trip.pass) || 0)), unit: 'L', rate: Number(trip.rate) || 0, amount: money(trip.freightDed) });
  }
  const mode = gstModes.find(row => row.code === r.gstMode), billed = money(r.billed ?? r.freight);
  const gstBilled = mode?.charged ? money(billed * mode.percent / 100) : money(r.gst ?? 0), shortGst = money(Math.max(0, gstBilled - money(r.gst ?? 0)));
  if (shortGst > 0) lines.push({ description: 'GST on the short quantity' + (mode ? ' @ ' + mode.percent + '%' : ''), qty: '', unit: '', rate: '', amount: shortGst });
  const amount = money(lines.reduce((sum, line) => sum + line.amount, 0));
  if (!(amount > 0) || !party) return null;
  return { number: r.voucher?.number ?? formatIndentNumber(advice.number || ''), day: advice.day, party, location: r.location ?? d.location ?? advice.site,
    advice: formatIndentNumber(advice.number || ''), bill: String(d.bill ?? ''), billDate: d.billDate ?? '', fromDate: d.fromDate ?? '', toDate: d.toDate ?? '',
    lines, amount, words: rupeesInWords(amount), language: debitNoteLanguage };
}

// The email that carries the debit note PDF to the transporter.
export function debitNoteMail(note, to = transporterEmail(note.party)) {
  const subject = 'Debit Note ' + note.number + ' · ' + rupees(note.amount) + ' · Freight bill ' + note.bill;
  const body = ['Dear Sir / Madam,', '',
    'Please find attached our Debit Note No. ' + note.number + ' dated ' + shown(note.day) + ' for ' + rupees(note.amount) + ' (' + note.words + '),',
    'raised against your freight bill No. ' + note.bill + (note.billDate ? ' dated ' + shown(note.billDate) : '') + ' for the shortage of diesel and freight on the short quantity.',
    '', 'The amount has been deducted from your freight payment. Kindly account for it in your books.', '',
    'Regards,', 'Accounts · Diesel Department', 'Caliber Mining and Logistics Ltd'].join('\n');
  return { to, subject, body, attachment: (note.number || 'debit-note').replace(/[^\w.-]+/g, '-') + '.pdf',
    status: to ? 'Drafted' : 'Drafted · no email ID', note: to ? 'Ready to go to ' + to + '. Diesel does not send email yet, so it is kept as a draft.'
      : 'The Account Master has no email ID for ' + note.party + '. Add the Office Email Id there and the debit note will be addressed to it.' };
}
