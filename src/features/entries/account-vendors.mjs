// Parties from the Account Master, offered as the vendor on a purchase order with their address and contact.
import { masterRows, onMasterChange } from './live-masters.mjs';

const join = (...parts) => parts.map(part => String(part ?? '').trim().replace(/[,\s]+$/, '')).filter(Boolean).join(', ');
const build = () => [...new Map(masterRows('account-master').filter(account => account.Status !== 'Inactive' && account['A/C Name'])
  .map(account => [account['A/C Name'], {
    name: account['A/C Name'], code: account['A/C Code'],
    address: join(account['Office Address 1'] ?? account['Work Address 1'], account['Office City'] ?? account['Work City'],
      account['Office State'] ?? account['Work State'], account['Office Pin Code'] ?? account['Work Pin Code']),
    contact: String(account['Contact No.'] ?? account['Work Mobile No'] ?? '').trim(),
    // What the payment section shows for tax deducted at source.
    tdsNature: account['TDS / TCS Applicable'] === 'Yes' ? String(account['TDS Nature'] ?? '').trim() : '',
    tdsPayee: account['TDS / TCS Applicable'] === 'Yes' ? String(account['TDS Payee Category'] ?? '').trim() : '',
  }])).values()].sort((first, second) => first.name.localeCompare(second.name));
// One list, kept current: when an account is saved in the Account Master it joins this list, so every form offers it.
export const accountVendors = build();
onMasterChange(slug => { if (slug === 'account-master') accountVendors.splice(0, accountVendors.length, ...build()); });
export const accountVendor = name => accountVendors.find(vendor => vendor.name === name);
