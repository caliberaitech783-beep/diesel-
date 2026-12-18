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

// Material total, Basic Excise Duty (₹ per litre on the challan quantity), VAT (% of material and duty, kept to the paisa, not rounded)
// and the round off to the whole rupee, giving the P.B. (purchase bill) amount.
export function billFigures(lines, { bedRate, vatPercent, roundOff } = {}) {
  const rows = Array.isArray(lines) ? lines : [];
  const base = r2(rows.reduce((sum, line) => sum + figure(line.chq) * figure(line.rate), 0));
  const qty = Math.round(rows.reduce((sum, line) => sum + figure(line.chq), 0) * 1e4) / 1e4;
  const received = Math.round(rows.reduce((sum, line) => sum + figure(line.rec), 0) * 1e4) / 1e4;
  const bed = r2(qty * figure(bedRate)), vat = r2((base + bed) * figure(vatPercent) / 100), sub = r2(base + bed + vat);
  const auto = r2(Math.round(sub) - sub), typed = typedRoundOff(roundOff), rnd = typed ?? auto;
  return { base, qty, received, bed, vat, auto, roundOff: rnd, typedRoundOff: typed !== null && typed !== auto, pb: r2(sub + rnd) };
}

// The pass: TDS on the material total, to the whole rupee; net balance is the P.B. amount less the TDS.
// taxed: basic value of this bill's purchase order already taxed on its advances; TDS is deducted only on the rest,
// to the nearest rupee, so no rupee of basic carries TDS twice.
export function passFigures(bill, { tdsPercent, taxed = 0 } = {}) {
  const used = Math.min(bill.base, Math.max(0, figure(taxed))), tdsOn = r2(bill.base - used);
  const tds = Math.round(tdsOn * figure(tdsPercent) / 100);
  return { pass: bill.pb, tdsOn, taxedBefore: r2(used), tds, deducted: tds, net: r2(bill.pb - tds) };
}

// The last three characters of a GSTIN, as typed on the bill.
export const gstinTail = value => String(value ?? '').trim().toUpperCase();
export const natureOfSupply = ['Non-GST supplies', 'Taxable supplies', 'Exempt supplies', 'Nil rated supplies'];
