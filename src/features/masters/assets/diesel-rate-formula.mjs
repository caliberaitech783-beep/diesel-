// The Rate Master follows the owner's rate sheet, all in ₹ per litre:
//   CST               = (basic + excise + additional excise + special additional excise + AID) × 14.9%, never typed
//   Landed Rate       = basic − discount on basic price + excise + additional excise + special additional excise + AID + CST
//   Gross landed cost = Landed Rate − discount amount
//   Net landed cost   = Gross landed cost + freight rate
// The discount type (Post sale or Delivered) is kept on the record; it does not change the figures.
// The CST percent: CST is this share of the basic rate and the duties, before any discount.
export const cstPercent = 14.9;
const four = value => Math.round((value + Number.EPSILON) * 10000) / 10000;

export const discountTypes = ['Post sale', 'Delivered'];

export function rateSheet({ basic, discount, excise, additionalExcise, specialExcise, aid, cst, discountType, postSaleDiscount, freight }) {
  const decimal = value => typeof value === 'number' ? Number.isFinite(value) && value >= 0 : typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim());
  const blank = value => value === undefined || value === null || String(value).trim() === '';
  // Only the basic rate is asked for; any other box left empty counts as nil.
  if (!decimal(basic)) return null;
  const optional = [discount, additionalExcise, specialExcise, aid, postSaleDiscount, freight, excise];
  if (optional.some(value => !blank(value) && !decimal(value))) return null;
  const [less, additional, special, infra, later, carriage, duty] = optional.map(value => blank(value) ? 0 : Number(value));
  const duties = Number(basic) + duty + additional + special + infra;
  // An amount needs its type, so the record says what kind of discount it is.
  if (later > 0 && !discountTypes.includes(discountType)) return null;
  // A typed CST is ignored: it is always worked out, to the fifth decimal as the supplier's invoice prints it.
  const worked = Math.round((duties * cstPercent / 100 + Number.EPSILON) * 100000) / 100000;
  const landed = four(duties - less + worked), gross = four(landed - later), net = four(gross + carriage);
  if (!(Number(basic) > 0 && landed > 0 && gross > 0)) return null;
  return { cst: worked, landed, gross, net };
}
