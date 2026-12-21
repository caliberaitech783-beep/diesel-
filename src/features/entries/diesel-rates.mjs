import { savedRateSheet } from '../masters/assets/diesel-rate-formula.mjs';
// The Rate Master as the purchase order reads it: one plain row per saved record, rates in ₹ per litre.
import { accountVendors } from './account-vendors.mjs';

const text = value => String(value ?? '').trim();
const amount = value => text(value) === '' || !Number.isFinite(Number(value)) ? undefined : Number(value);

export function dieselRateRows(records) {
  // The master may hold the vendor's account code; the order holds the vendor's name.
  const byCode = new Map(accountVendors.map(vendor => [text(vendor.code).toLowerCase(), vendor.name]));
  return (records ?? []).filter(record => record?.values && record.status !== 'deleted').map(({ values: v }) => ({
    supplier: byCode.get(text(v.Supplier).toLowerCase()) ?? text(v.Supplier), location: text(v.Location), depot: text(v.Depot),
    from: text(v['Effective from']), to: text(v['Effective to']),
    basic: amount(v['Basic rate (₹/Ltr)']), discount: amount(v['Discount (₹/Ltr) on Basic price']), excise: amount(v['Excise duty (₹/Ltr)']),
    additionalExcise: amount(v['Additional Excise duty (₹/Ltr)']), specialExcise: amount(v['Special Additional Excise duty (₹/Ltr)']),
    aid: amount(v['AID (₹/Ltr)']), cst: amount(v['VAT (₹/Ltr)'] ?? v['CST (₹/Ltr)']), diesel: amount(v['Landed Rate (₹/Ltr)'] ?? v['Diesel rate (₹/Ltr), worked out']),
    freight: amount(v['Freight rate (₹/Ltr)'] ?? v['Transportation rate (₹/Ltr)']),
    gross: amount(savedRateSheet(v)?.gross ?? v['Gross landed cost (₹/Ltr)']), net: amount(savedRateSheet(v)?.net ?? v['Net landed cost (₹/Ltr)']),
  })).filter(row => row.supplier && row.diesel > 0);
}

// The Tax Master (TDS) as the purchase order's payment section reads it: the rate for a nature of payment and payee category.
// The Tax Master (TDS) as people see it: the records saved in Diesel, and the company workbook's records they do not replace.
export function taxMasterRecords(saved, company) {
  const kept = (saved ?? []).filter(record => record?.values), code = record => text(record.code ?? record.values?.TDS_Code).toLowerCase();
  const codes = new Set(kept.map(code)), sources = new Set(kept.map(record => record.companySourceId).filter(Boolean));
  return [...kept, ...(company ?? []).filter(record => !sources.has(record.id) && !codes.has(code(record)))];
}

export function tdsRateRows(records) {
  return (records ?? []).filter(record => record?.values && record.status !== 'deleted').map(({ values: v }) => ({
    // The master's own headings first, then the headings of its earlier layout.
    names: [v.TDS_Code, v.Nature_of_Payment, v.New_Section_2025, v.Legacy_Section_1961,
      v['Tax Section Code'], v['Tax Section Name'], v['Section of Income-tax Act'], v['Nature of payment']].map(text).filter(Boolean),
    // How the record reads in a list: its nature of payment, then its section.
    label: [text(v.Nature_of_Payment ?? v['Nature of payment'] ?? v['Tax Section Name']), text(v.Legacy_Section_1961 ?? v['Section of Income-tax Act'] ?? v['Tax Section Code'])].filter(Boolean).join(' · '),
    payee: text(v.Deductee_Type ?? v['Payee category']), rate: amount(text(v['Standard_Rate_%'] ?? v['Rate with PAN (%)']).replace(/\s*%$/, '')),
    active: text(v.Status).toLowerCase() !== 'inactive',
  })).filter(row => row.active && row.names.length && row.rate >= 0).map(({ active, ...row }) => row);
}

// The Account Master's bank details and TDS answers for each party, as saved in Diesel, by the party's name.
export function accountBankRows(records) {
  const one = value => text(Array.isArray(value) ? value.find(item => text(item)) : value);
  return Object.fromEntries((records ?? []).filter(record => record?.values && record.status !== 'deleted' && one(record.values['A/C Name'])).map(({ values: v }) => {
    const taxed = one(v['TDS / TCS Applicable']);
    return [one(v['A/C Name']), { bankName: one(v['Bank Name']), ifsc: one(v['IFSC Code']), accountType: one(v['Account Type']), accountNo: one(v['Account No']),
      ...(taxed ? { tdsNature: taxed === 'Yes' ? one(v['TDS Nature']) : '', tdsPayee: taxed === 'Yes' ? one(v['TDS Payee Category']) : '' } : {}) }];
  }));
}
