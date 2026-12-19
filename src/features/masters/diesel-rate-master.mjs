export const dieselRateMaster = [
  {
    name: 'Supplier and validity',
    fields: [
      { label: 'Location', required: false },
      { label: 'Supplier', required: true, key: 'rate-supplier' },
      { label: 'Depot', required: true, key: 'rate-depot' },
      { label: 'Price basis (EXMI / Delivered)', required: true, options: ['EXMI', 'Delivered'] },
      { label: 'Effective from', required: true, type: 'date' },
      { label: 'Effective to', required: false, type: 'date' },
    ],
  },
  {
    name: 'Rate components',
    // The owner's rate sheet, column for column. VAT, Landed Rate and both landed costs are worked out, never typed.
    fields: [
      { label: 'Basic rate (₹/Ltr)', required: true, type: 'number', key: 'basic-rate' },
      { label: 'Discount (₹/Ltr) on Basic price', required: false, type: 'number', key: 'rate-discount', aliases: ['Discount (₹/Ltr) on Basisc price'] },
      { label: 'Excise duty (₹/Ltr)', required: false, type: 'number', key: 'excise-duty' },
      { label: 'Additional Excise duty (₹/Ltr)', required: false, type: 'number', key: 'additional-excise' },
      { label: 'Special Additional Excise duty (₹/Ltr)', required: false, type: 'number', key: 'special-excise' },
      { label: 'AID (₹/Ltr)', required: false, type: 'number', key: 'aid' },
      { label: 'VAT (%)', required: false, type: 'number', key: 'cst-percent', aliases: ['CST (%)'], hint: 'VAT rate in percent. VAT amount is rounded to 4 decimals.' },
      { label: 'VAT (₹/Ltr)', required: false, type: 'number', readOnly: true, key: 'cst', aliases: ['VAT', 'CST', 'CST (₹/Ltr)'], hint: 'VAT % on Basic rate plus Excise, Additional Excise, Spl. Additional Excise and AID.' },
      {
        label: 'Landed Rate (₹/Ltr)',
        required: true,
        type: 'number',
        readOnly: true,
        key: 'worked-out-rate',
        hint: 'Basic rate less the discount on basic price, plus excise, additional excise, special additional excise, AID and VAT.',
      },
      // The type says what kind of discount it is; the amount comes off the Landed Rate to give the gross landed cost.
      { label: 'Discount type', required: false, options: ['Post sale', 'Delivered'], key: 'rate-discount-type' },
      { label: 'Discount amount (₹/Ltr)', required: false, type: 'number', key: 'post-sale-discount', aliases: ['Discount type (invoice discount / post-sale discount)', 'Post-sale discount (₹/Ltr)'] },
      { label: 'Freight rate (₹/Ltr)', required: false, type: 'number', key: 'transport-rate' },
      { label: 'Gross landed cost (₹/Ltr)', required: false, type: 'number', readOnly: true, key: 'landed-cost', hint: 'Landed Rate less the VAT amount and the discount amount.' },
      { label: 'Net landed cost (₹/Ltr)', required: false, type: 'number', readOnly: true, key: 'net-landed-cost', hint: 'Gross landed cost (without VAT) plus the freight rate.' },
    ],
  },
];
