// The Rate Master follows the owner's rate sheet, all in ₹ per litre:
//   CST               = (basic + excise + additional excise + special additional excise + AID) × 14.9%
//   Landed Rate       = basic − discount + excise + additional excise + special additional excise + AID + CST
//                       − the discount amount when its type is Delivered (given at delivery)
//   Gross landed cost = Landed Rate + freight rate
//   Net landed cost   = Gross landed cost − the discount amount when its type is Post sale (a later credit note)
export const cstPercent = 14.9;
const four = value => Math.round((value + Number.EPSILON) * 10000) / 10000;

export const discountTypes = ['Post sale', 'Delivered'];

export function rateSheet({ basic, discount, excise, additionalExcise, specialExcise, aid, discountType, postSaleDiscount, freight }) {
  const decimal = value => typeof value === 'number' ? Number.isFinite(value) && value >= 0 : typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim());
  const blank = value => value === undefined || value === null || String(value).trim() === '';
  // Basic rate and excise duty are asked for; an empty box elsewhere counts as nil.
  if (!decimal(basic) || !decimal(excise)) return null;
  const optional = [discount, additionalExcise, specialExcise, aid, postSaleDiscount, freight];
  if (optional.some(value => !blank(value) && !decimal(value))) return null;
  const [less, additional, special, infra, later, carriage] = optional.map(value => blank(value) ? 0 : Number(value));
  const duties = Number(basic) + Number(excise) + additional + special + infra;
  // An amount needs its type, since the type decides where it comes off.
  if (later > 0 && !discountTypes.includes(discountType)) return null;
  const atDelivery = discountType === 'Delivered' ? later : 0, byCreditNote = discountType === 'Post sale' ? later : 0;
  const cst = four(duties * cstPercent / 100), landed = four(duties - less - atDelivery + cst), gross = four(landed + carriage), net = four(gross - byCreditNote);
  if (!(Number(basic) > 0 && landed > 0 && net >= 0)) return null;
  return { cst, landed, gross, net };
}
