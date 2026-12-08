// The Supplier bill match (Purchase Bill & Pass) figures, worked out the same way in the browser and on the server.
// The bill is passed on the challan (invoice) quantity of its GRN.
const r2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
const figure = value => {
  const text = String(value ?? '').replace(/,/g, '').trim();
  return text === '' || !Number.isFinite(Number(text)) ? 0 : Number(text);
};
// A round off typed by hand; blank means the automatic one.
const typedRoundOff = value => {
  const text = String(value ?? '').replace(/,/g, '').trim();
  return text === '' || !Number.isFinite(Number(text)) ? null : r2(Number(text));
};

// Material total, Basic Excise Duty (₹ per litre on the challan quantity), VAT (% of material and duty, to the whole rupee)
// and the round off to the whole rupee, giving the P.B. (purchase bill) amount.
export function billFigures(lines, { bedRate, vatPercent, roundOff } = {}) {
  const rows = Array.isArray(lines) ? lines : [];
  const base = r2(rows.reduce((sum, line) => sum + figure(line.chq) * figure(line.rate), 0));
  const qty = Math.round(rows.reduce((sum, line) => sum + figure(line.chq), 0) * 1e4) / 1e4;
  const received = Math.round(rows.reduce((sum, line) => sum + figure(line.rec), 0) * 1e4) / 1e4;
  const bed = r2(qty * figure(bedRate)), vat = Math.round((base + bed) * figure(vatPercent) / 100), sub = r2(base + bed + vat);
  const auto = r2(Math.round(sub) - sub), typed = typedRoundOff(roundOff), rnd = typed ?? auto;
  return { base, qty, received, bed, vat, auto, roundOff: rnd, typedRoundOff: typed !== null && typed !== auto, pb: r2(sub + rnd) };
}

// The pass: TDS on the material total, surcharge on the TDS, cess on both, each to the whole rupee; net balance is the P.B. amount less them.
export function passFigures(bill, { tdsPercent, surchargePercent, cessPercent } = {}) {
  const tds = Math.round(bill.base * figure(tdsPercent) / 100), surcharge = Math.round(tds * figure(surchargePercent) / 100);
  const cess = Math.round((tds + surcharge) * figure(cessPercent) / 100);
  return { pass: bill.pb, tdsOn: bill.base, tds, surcharge, cess, deducted: tds + surcharge + cess, net: r2(bill.pb - tds - surcharge - cess) };
}

// The last three characters of a GSTIN, as typed on the bill.
export const gstinTail = value => String(value ?? '').trim().toUpperCase();
export const natureOfSupply = ['Non-GST supplies', 'Taxable supplies', 'Exempt supplies', 'Nil rated supplies'];
