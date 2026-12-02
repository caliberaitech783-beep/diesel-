// Reads an invoice photo or scanned PDF through Google Gemini, for the files the built-in reader cannot read.
// The key stays on the server: it comes from the environment and is sent only to Google, never to the browser or a log.
const endpoint = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const words = ['supplierName', 'invoiceNo', 'invoiceDate', 'dispatchAt', 'dcpiNo', 'deliveryNo', 'vehicleNo', 'transporter', 'lrNo', 'shipmentNo', 'sealNos', 'driverName', 'driverLicence'];
const figures = ['invoiceKl', 'invoiceAmount', 'loadingDensity', 'loadingTemperature', 'rateBasic', 'rateExcise', 'rateAddlExcise', 'rateSpecial', 'rateAid', 'rateCstPercent', 'rateCst'];
const schema = { type: 'object', properties: Object.fromEntries([...words.map(key => [key, { type: ['string', 'null'] }]), ...figures.map(key => [key, { type: ['number', 'null'] }])]) };
const ask = `This is a tax invoice for diesel (HSD) from an Indian oil company to a buyer. Read it and return these details as JSON. Use null for anything not clearly printed; never guess.
supplierName: the selling company. invoiceNo. invoiceDate as YYYY-MM-DD. dispatchAt: date and time of removal of goods as DD-MM-YYYY HH:MM. dcpiNo. deliveryNo. shipmentNo.
invoiceKl: quantity in kilolitres (litres divided by 1000). invoiceAmount: total value of goods in rupees.
vehicleNo: tanker registration without spaces. transporter. lrNo: LR / RR / BL number. sealNos: seal numbers separated by commas. driverName. driverLicence.
loadingDensity: density at 15 °C. loadingTemperature: loading temperature in °C.
Rates in rupees per litre: rateBasic (a rate printed per KL divided by 1000), rateExcise (basic excise duty), rateAddlExcise (additional duty of excise), rateSpecial (special additional duty), rateAid (AID cess), rateCst (CST amount divided by litres). rateCstPercent: the CST percentage.`;

export const invoiceKind = bytes => bytes.subarray(0, 5).toString('latin1') === '%PDF-' ? 'application/pdf'
  : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : bytes.subarray(1, 4).toString('latin1') === 'PNG' ? 'image/png' : null;

// The model's answer, wherever the reply carries it: the first text that holds a JSON object.
function answer(reply) {
  const seen = [];
  (function walk(value) {
    if (typeof value === 'string') { if (value.includes('{')) seen.push(value); }
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') { if (typeof value.output_text === 'string') seen.unshift(value.output_text); Object.values(value).forEach(walk); }
  })(reply);
  for (const text of seen) { try { const found = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); if (found && typeof found === 'object' && !Array.isArray(found)) return found; } catch { /* the next text */ } }
  return null;
}

// Only what reads as a sound value is kept; anything doubtful is left for the person to type.
export function soundDetails(raw, today = new Date().toISOString().slice(0, 10)) {
  const details = {};
  for (const key of words) { const value = typeof raw?.[key] === 'string' ? raw[key].replace(/[\x00-\x1f]/g, ' ').trim() : ''; if (value && value.length <= 160 && !/[<>]/.test(value) && !/^(null|n\/?a|none|-+)$/i.test(value)) details[key] = value; }
  for (const key of figures) { const value = typeof raw?.[key] === 'number' ? raw[key] : NaN; if (Number.isFinite(value) && value >= 0 && value < 1e10) details[key] = Math.round(value * 1e5) / 1e5; }
  if (details.vehicleNo) { const plate = details.vehicleNo.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (/^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{4}$/.test(plate)) details.vehicleNo = plate; else delete details.vehicleNo; }
  if (details.invoiceDate && !(/^\d{4}-\d{2}-\d{2}$/.test(details.invoiceDate) && Number.isFinite(Date.parse(details.invoiceDate)) && details.invoiceDate <= today && details.invoiceDate >= '2020-01-01')) delete details.invoiceDate;
  if (details.invoiceNo && !/^[A-Za-z0-9][A-Za-z0-9\/ .-]{0,39}$/.test(details.invoiceNo)) delete details.invoiceNo;
  if (details.invoiceAmount === 0) delete details.invoiceAmount;
  if (details.invoiceKl === 0 || details.invoiceKl > 100) delete details.invoiceKl;
  // Density is printed in kg per litre (about 0.83) or kg per cubic metre (about 830).
  if (details.loadingDensity !== undefined && !((details.loadingDensity >= 0.7 && details.loadingDensity <= 0.95) || (details.loadingDensity >= 700 && details.loadingDensity <= 950))) delete details.loadingDensity;
  if (details.loadingTemperature > 80) delete details.loadingTemperature;
  if (details.rateBasic > 1000) delete details.rateBasic;
  return details;
}

export function createInvoiceAi({ key = process.env.INVOICE_READER_API_KEY, model = process.env.INVOICE_READER_MODEL || 'gemini-3.8-flash', send = globalThis.fetch, wait = 30000 } = {}) {
  const enabled = Boolean(key && String(key).trim() && typeof send === 'function');
  return {
    enabled,
    // The details read from the file, or null when the service gives nothing usable in time.
    async read(bytes) {
      const kind = enabled ? invoiceKind(bytes) : null;
      if (!kind) return null;
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), wait);
      try {
        const response = await send(endpoint, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': String(key).trim() },
          body: JSON.stringify({ model, store: false, input: [{ type: kind === 'application/pdf' ? 'document' : 'image', data: bytes.toString('base64'), mime_type: kind }, { type: 'text', text: ask }],
            response_format: { type: 'text', mime_type: 'application/json', schema } }) });
        if (!response.ok) return null;
        const found = answer(await response.json());
        return found ? soundDetails(found) : null;
      } catch { return null; }
      finally { clearTimeout(timer); }
    },
  };
}
