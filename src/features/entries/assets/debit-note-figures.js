// The figures of a Debit note, worked out the same way on the form and on the server.
export const debitNoteTransTypes = ['GST Inter State', 'GST Intra State'];
export const debitNoteReasons = ['01-Sales Return', '02-Post Sale Discount', '03-Deficiency in Services', '04-Correction in Invoice',
  '05-Change in POS', '06-Finalization of Provisional Assessment', '07-Others'];
export const debitNoteModules = ['Freight Advice', 'Purchase Bill', 'GRN'];
export const debitNoteGstRates = ['0', '5', '12', '18', '28'];

const r2 = value => Math.round((Number(value) || 0) * 100) / 100;

// Lines: { qty, rate } each; the amount is qty × rate. GST is IGST between states, CGST + SGST in half within one.
export function debitNoteFigures(lines, { gstRate = 0, transType = 'GST Inter State' } = {}) {
  const rows = (Array.isArray(lines) ? lines : []).map(line => ({ ...line, amount: r2(Number(line.qty) * Number(line.rate)) }));
  const taxable = r2(rows.reduce((sum, row) => sum + row.amount, 0)), rate = Number(gstRate) || 0;
  const tax = r2(taxable * rate / 100), inter = transType !== 'GST Intra State';
  const cgst = inter ? 0 : r2(tax / 2), sgst = inter ? 0 : r2(tax - cgst), igst = inter ? tax : 0;
  const gross = r2(taxable + tax), amount = Math.round(gross), roundOff = r2(amount - gross);
  return { rows, taxable, gstRate: rate, inter, igst, cgst, sgst, tax, roundOff, amount };
}

const paiseWords = n => rupeesInWords(n).replace(/^Rupees | Only$/g, '');
// Indian words for a rupee amount: crore, lakh, thousand, and the paise when there are any.
export function rupeesInWords(value) {
  const whole = Math.abs(Number(value) || 0), paise = Math.round((whole - Math.floor(whole)) * 100);
  if (paise > 0 && paise < 100) return rupeesInWords(Math.floor(whole)).replace(/ Only$/, '') + ' and ' + paiseWords(paise) + ' Paise Only';
  const n = Math.round(whole);
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = x => x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : '');
  const three = x => (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + two(x % 100);
  if (n === 0) return 'Rupees Zero Only';
  const crore = Math.floor(n / 1e7), lakh = Math.floor(n / 1e5) % 100, thousand = Math.floor(n / 1e3) % 100, rest = n % 1000;
  const parts = [crore ? (crore >= 1000 ? rupeesInWords(crore).replace(/^Rupees | Only$/g, '') : three(crore)) + ' Crore' : '', lakh ? two(lakh) + ' Lakh' : '', thousand ? two(thousand) + ' Thousand' : '', rest ? three(rest) : ''];
  return 'Rupees ' + parts.filter(Boolean).join(' ') + ' Only';
}
