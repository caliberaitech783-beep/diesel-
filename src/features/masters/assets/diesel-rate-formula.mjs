// The Rate Master follows the owner's rate sheet, all in ₹ per litre:
//   CST               is typed by hand; an empty box counts as nil
//   Landed Rate       = basic − discount on basic price + excise + additional excise + special additional excise + AID + CST
//   Gross landed cost = Landed Rate − discount amount
//   Net landed cost   = Gross landed cost + freight rate
// The discount type (Post sale or Delivered) is kept on the record; it does not change the figures.
// The tax percent the site ledger assumes for a rate; CST itself is no longer worked out from it.
export const cstPercent = 14.9;
const four = value => Math.round((value + Number.EPSILON) * 10000) / 10000;

export const discountTypes = ['Post sale', 'Delivered'];

export function rateSheet({ basic, discount, excise, additionalExcise, specialExcise, aid, cst, discountType, postSaleDiscount, freight }) {
  const decimal = value => typeof value === 'number' ? Number.isFinite(value) && value >= 0 : typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim());
  const blank = value => value === undefined || value === null || String(value).trim() === '';
  // Only the basic rate is asked for; any other box left empty counts as nil.
  if (!decimal(basic)) return null;
  const optional = [discount, additionalExcise, specialExcise, aid, postSaleDiscount, freight, cst, excise];
  if (optional.some(value => !blank(value) && !decimal(value))) return null;
  const [less, additional, special, infra, later, carriage, tax, duty] = optional.map(value => blank(value) ? 0 : Number(value));
  const duties = Number(basic) + duty + additional + special + infra;
  // An amount needs its type, so the record says what kind of discount it is.
  if (later > 0 && !discountTypes.includes(discountType)) return null;
  const landed = four(duties - less + tax), gross = four(landed - later), net = four(gross + carriage);
  if (!(Number(basic) > 0 && landed > 0 && gross > 0)) return null;
  return { landed, gross, net };
}
