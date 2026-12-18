// The company's own bank accounts: what a payment is made from. A payment advice offers them as Cash / Bank and as the
// paying bank; the ledger named here is the one its Payment voucher credits (the bank account itself when left blank).
export const bankMaster = [
  {
    name: 'Bank account',
    fields: [
      { label: 'Account No.', required: true },
      { label: 'Bank Account', required: true, hint: 'How the account is shown when a payment is made from it, e.g. HDFC BANK LTD · SADAR · 8014.' },
      { label: 'Account Name', required: true },
      { label: 'Bank Name', required: true },
      { label: 'Branch', required: false },
      { label: 'IFSC Code', required: false },
      { label: 'Account Type', required: false, options: ['Current', 'Savings', 'Cash Credit', 'Overdraft'] },
      { label: 'Ledger (Account Master)', required: false, hint: 'The Account Master ledger a Payment voucher credits for this account.' },
      { label: 'Status', required: true },
    ],
  },
];
