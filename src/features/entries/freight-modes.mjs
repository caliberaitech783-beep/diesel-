// Freight Type on a purchase order: FOR (delivered, freight in the rate) or To Pay, carried either by the company's own
// fleet (In House) or by an outside transporter (Outsourced). Both To Pay kinds are the 'Ex-depot' basis underneath.
export const inHouseTransporter = { code: 'CMLL', name: 'CALIBER MINING AND LOGISTICS LIMITED' };
export const freightModes = [
  { label: 'FOR (Delivered)', basis: 'Delivered', by: '' },
  { label: 'To Pay (In House)', basis: 'Ex-depot', by: 'In House' },
  { label: 'To Pay (Outsourced)', basis: 'Ex-depot', by: 'Outsourced' },
];
// The name shown for an order's freight: an older To Pay order without a carrier kind reads as Outsourced.
// The same three Freight Types on every entry that has one (Material In, GRN, Freight Advice, Inter Unit Transfer).
// Values saved before read as their new name: FOR / Paid / Included in Invoice are FOR (Delivered); To Pay and EX-PLANT
// are To Pay (Outsourced). To Bill stays To Bill.
export const freightTypes = freightModes.map(mode => mode.label);
export const olderFreightTypes = ['FOR', 'To Pay', 'To Bill', 'Paid', 'To Be Billed', 'Included in Invoice', 'Paid (by supplier)', 'EX-PLANT'];
const older = { FOR: 'FOR (Delivered)', Paid: 'FOR (Delivered)', 'Paid (by supplier)': 'FOR (Delivered)', 'Included in Invoice': 'FOR (Delivered)', 'To Pay': 'To Pay (Outsourced)', 'EX-PLANT': 'To Pay (Outsourced)', 'To Be Billed': 'To Bill' };
export const freightTypeOf = value => freightTypes.includes(value) ? value : older[value] ?? String(value ?? '');
// Freight is the buyer's cost only on To Pay; under FOR (freight in the rate) and To Bill it is nil.
export const freightPaidByBuyer = value => /^To Pay/.test(freightTypeOf(value));
// The choices for a Freight Type box: the three, and a value saved before that is not one of them.
export const freightChoices = saved => [...freightTypes, ...(saved && !freightTypes.includes(saved) ? [saved] : [])];
export const freightTypeName = data => data?.basis === 'Delivered' ? 'FOR (Delivered)'
  : data?.basis === 'Ex-depot' ? 'To Pay (' + (data.freightBy || 'Outsourced') + ')'
  : data?.basis === 'To Bill' ? 'To Bill' : data?.basis ?? '';
// The choices of a Transporter box that follows a purchase order: the listed names, those typed by hand on the orders
// (they are in no master), and the one saved on this entry.
export const withTypedCarriers = (choices, rows, saved) => {
  const typed = [...(rows ?? []).filter(row => row.type === 'E2').map(row => row.data?.transporter), saved].map(name => String(name ?? '').trim());
  return [...choices, ...[...new Set(typed)].filter(name => name && name !== inHouseTransporter.code && !choices.some(([value]) => value === name)).map(name => [name, name])];
};
