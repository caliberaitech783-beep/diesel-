// The Rate Master follows the owner's rate sheet, all in ₹ per litre:
//   VAT amount        = (basic + excise + additional excise + special additional excise + AID) × VAT %, rounded to 4 decimals
//   Landed Rate       (5 decimals) = basic − discount on basic price + excise + additional excise + special additional excise + AID + VAT amount
//   Gross landed cost = Landed Rate − discount amount (VAT at its VAT % included)
//   Net landed cost   = Gross landed cost + freight rate (nil on a Delivered price basis)
// The VAT percent is typed on each rate. A rate saved before the box existed was worked at 14.9%.
export const cstPercent = 14.9;
const four = value => Math.round((value + Number.EPSILON) * 10000) / 10000;
// The Landed Rate and the landed costs are kept to 5 decimals.
const five = value => Math.round((value + Number.EPSILON) * 100000) / 100000;

export const discountTypes = ['Post sale', 'Delivered'];

export function rateSheet({ basic, discount, excise, additionalExcise, specialExcise, aid, cstRate, discountType, postSaleDiscount, freight, basis }) {
  const decimal = value => typeof value === 'number' ? Number.isFinite(value) && value >= 0 : typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim());
  const blank = value => value === undefined || value === null || String(value).trim() === '';
  // Only the basic rate is asked for; any other box left empty counts as nil.
  if (!decimal(basic)) return null;
  const optional = [discount, additionalExcise, specialExcise, aid, postSaleDiscount, freight, excise, cstRate];
  if (optional.some(value => !blank(value) && !decimal(value))) return null;
  const [less, additional, special, infra, later, typedFreight, duty, percent] = optional.map(value => blank(value) ? 0 : Number(value));
  if (percent > 100) return null;
  // An amount needs its type, so the record says what kind of discount it is.
  if (later > 0 && !discountTypes.includes(discountType)) return null;
  if (less > Number(basic)) return null;
  const carriage = basis === 'Delivered' ? 0 : typedFreight;
  const duties = Number(basic) + duty + additional + special + infra;
  const cst = four(duties * percent / 100);
  const landed = five(duties - less + cst), gross = five(landed - later), net = five(gross + carriage);
  if (!(Number(basic) > 0 && landed > 0 && gross > 0 && net > 0)) return null;
  return { cst, landed, gross, net };
}

// Why a rate cannot be saved, in plain words, or '' when it can.
export function rateProblem(input) {
  const number = value => value === undefined || value === null || String(value).trim() === '' ? 0 : Number(value);
  if (!(number(input.basic) > 0)) return 'Basic rate must be greater than 0.';
  if (number(input.discount) > number(input.basic)) return 'The discount on basic price cannot be more than the basic rate.';
  if (number(input.cstRate) > 100) return 'VAT (%) cannot be more than 100.';
  if (number(input.postSaleDiscount) > 0 && !discountTypes.includes(input.discountType)) return 'Choose the discount type for the discount amount.';
  if (!rateSheet(input)) return 'The rate cannot be saved: rates cannot be negative, and the gross and net landed cost must stay above 0.';
  return '';
}

// A saved Rate Master record worked out again from its own boxes, so every reader shows the costs as worked out now.
export function savedRateSheet(v) {
  if (!v || v['Basic rate (₹/Ltr)'] === undefined) return null;
  return rateSheet({ basic: v['Basic rate (₹/Ltr)'], discount: v['Discount (₹/Ltr) on Basic price'], excise: v['Excise duty (₹/Ltr)'],
    additionalExcise: v['Additional Excise duty (₹/Ltr)'], specialExcise: v['Special Additional Excise duty (₹/Ltr)'], aid: v['AID (₹/Ltr)'],
    cstRate: v['VAT (%)'] ?? v['CST (%)'] ?? ((v['VAT (₹/Ltr)'] ?? v['CST (₹/Ltr)']) !== undefined ? '14.9' : undefined), discountType: v['Discount type'],
    postSaleDiscount: v['Discount amount (₹/Ltr)'], freight: v['Freight rate (₹/Ltr)'], basis: v['Price basis (EXMI / Delivered)'] });
}
