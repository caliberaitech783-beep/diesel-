// Freight Type on a purchase order: FOR (delivered, freight in the rate) or To Pay, carried either by the company's own
// fleet (In House) or by an outside transporter (Outsourced). Both To Pay kinds are the 'Ex-depot' basis underneath.
export const inHouseTransporter = { code: 'CMLL', name: 'CALIBER MINING AND LOGISTICS LIMITED' };
export const freightModes = [
  { label: 'FOR (Delivered)', basis: 'Delivered', by: '' },
  { label: 'To Pay (In House)', basis: 'Ex-depot', by: 'In House' },
  { label: 'To Pay (Outsourced)', basis: 'Ex-depot', by: 'Outsourced' },
];
// The name shown for an order's freight: an older To Pay order without a carrier kind reads as Outsourced.
export const freightTypeName = data => data?.basis === 'Delivered' ? 'FOR (Delivered)'
  : data?.basis === 'Ex-depot' ? 'To Pay (' + (data.freightBy || 'Outsourced') + ')'
  : data?.basis === 'To Bill' ? 'To Bill' : data?.basis ?? '';
