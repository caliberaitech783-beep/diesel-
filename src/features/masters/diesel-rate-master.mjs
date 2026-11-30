export const dieselRateMaster = [
  {
    name: 'Supplier and validity',
    fields: [
      { label: 'Location', required: false },
      { label: 'Supplier', required: true },
      { label: 'Depot', required: true },
      { label: 'Price basis (EXMI / Delivered)', required: true, options: ['EXMI', 'Delivered'] },
      { label: 'Effective from', required: true, type: 'date' },
      { label: 'Effective to', required: false, type: 'date' },
    ],
  },
  {
    name: 'Rate components',
    // The owner's rate sheet, column for column. CST, Landed Rate and both landed costs are worked out, never typed.
    fields: [
      { label: 'Basic rate (₹/Ltr)', required: true, type: 'number', key: 'basic-rate' },
      { label: 'Discount (₹/Ltr) on Basic price', required: false, type: 'number', key: 'rate-discount', aliases: ['Discount (₹/Ltr) on Basisc price'] },
      { label: 'Excise duty (₹/Ltr)', required: true, type: 'number', key: 'excise-duty' },
      { label: 'Additional Excise duty (₹/Ltr)', required: false, type: 'number', key: 'additional-excise' },
      { label: 'Special Additional Excise duty (₹/Ltr)', required: false, type: 'number', key: 'special-excise' },
      { label: 'AID (₹/Ltr)', required: false, type: 'number', key: 'aid' },
      { label: 'CST (₹/Ltr)', required: false, type: 'number', readOnly: true, key: 'cst', hint: '14.9% of the basic rate plus excise, additional excise, special additional excise and AID.' },
      {
        label: 'Landed Rate (₹/Ltr)',
        required: true,
        type: 'number',
        readOnly: true,
        key: 'worked-out-rate',
        hint: 'Basic rate less the discount, plus excise, additional excise, special additional excise, AID and CST, less a Delivered discount.',
      },
      // Post sale: the amount comes back later by credit note, so it lowers only the net landed cost.
      // Delivered: the amount is given at delivery, so it lowers the Landed Rate and both landed costs.
      { label: 'Discount type', required: false, options: ['Post sale', 'Delivered'], key: 'rate-discount-type' },
      { label: 'Discount amount (₹/Ltr)', required: false, type: 'number', key: 'post-sale-discount', aliases: ['Discount type (invoice discount / post-sale discount)', 'Post-sale discount (₹/Ltr)'] },
      { label: 'Freight rate (₹/Ltr)', required: false, type: 'number', key: 'transport-rate' },
      { label: 'Gross landed cost (₹/Ltr)', required: false, type: 'number', readOnly: true, key: 'landed-cost', hint: 'Landed Rate plus the freight rate.' },
      { label: 'Net landed cost (₹/Ltr)', required: false, type: 'number', readOnly: true, key: 'net-landed-cost', hint: 'Gross landed cost less a Post sale discount.' },
    ],
  },
];
