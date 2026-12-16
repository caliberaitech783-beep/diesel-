// Parties from the Account Master, offered as the vendor on a purchase order with their address and contact.
import { masterRows, onMasterChange } from './live-masters.mjs';
import vendorTypes from '../company-records/vendor-types.mjs';

// An account's Vendor Type: as saved in the Account Master, else from the master data sheet by its A/C Code.
export const vendorTypeOf = account => String(account?.['Vendor Type'] || vendorTypes[String(account?.['A/C Code'] ?? '').trim()] || '').trim().toUpperCase();
// The vendors a purchase order of this type may use: BULK vendors for a Bulk PO, RETAIL vendors for a Retail PO.
export const vendorTypeForOrder = orderType => /^retail$/i.test(String(orderType ?? '')) ? 'RETAIL' : /^bulk$/i.test(String(orderType ?? '')) ? 'BULK' : '';

const join = (...parts) => parts.map(part => String(part ?? '').trim().replace(/[,\s]+$/, '')).filter(Boolean).join(', ');
// A registration number is a GSTIN only when it has the 15-character GSTIN shape.
const gstinOf = value => { const text = String(value ?? '').trim().toUpperCase(); return /^\d{2}[A-Z0-9]{13}$/.test(text) ? text : ''; };
const build = () => [...new Map(masterRows('account-master').filter(account => account.Status !== 'Inactive' && account['A/C Name'])
  .map(account => [account['A/C Name'], {
    name: account['A/C Name'], code: account['A/C Code'], vendorType: vendorTypeOf(account),
    address: join(account['Office Address 1'] ?? account['Work Address 1'], account['Office City'] ?? account['Work City'],
      account['Office State'] ?? account['Work State'], account['Office Pin Code'] ?? account['Work Pin Code']),
    contact: String(account['Contact No.'] ?? account['Work Mobile No'] ?? '').trim(),
    // The supplier bill shows the party's GSTIN (its registration number) and PAN, which is held inside the GSTIN.
    city: join(account['Office City'] ?? account['Work City'], account['Office State'] ?? account['Work State']),
    gstin: gstinOf(account['Registration No.'] ?? account.GSTIN),
    pan: String(account['PAN No.'] ?? account.PAN ?? '').trim().toUpperCase() || gstinOf(account['Registration No.'] ?? account.GSTIN).slice(2, 12),
    // What the payment section shows for tax deducted at source.
    tdsNature: account['TDS / TCS Applicable'] === 'Yes' ? String(account['TDS Nature'] ?? '').trim() : '',
    tdsPayee: account['TDS / TCS Applicable'] === 'Yes' ? String(account['TDS Payee Category'] ?? '').trim() : '',
  }])).values()].sort((first, second) => first.name.localeCompare(second.name));
// One list, kept current: when an account is saved in the Account Master it joins this list, so every form offers it.
export const accountVendors = build();
onMasterChange(slug => { if (slug === 'account-master') accountVendors.splice(0, accountVendors.length, ...build()); });
export const accountVendor = name => accountVendors.find(vendor => vendor.name === name);
