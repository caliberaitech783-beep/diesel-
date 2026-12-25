// Every report of this folder. Who may open each is in report-access.mjs.
import { vehicleReports } from './vehicle-reports.mjs';
import { stockReports } from './stock-reports.mjs';
import { buyingReports } from './buying-reports.mjs';
import { accountReports } from './account-reports.mjs';

export const reportPath = id => '/entries/report/' + id;
export const reports = [...vehicleReports, ...stockReports, ...buyingReports, ...accountReports];
export const reportById = id => reports.find(report => report.id === id);
export const reportAreas = { 'vehicle-fuel': ['Vehicle fuel', 'fuel'], stock: ['Stock', 'stock'], buy: ['Buying', 'buy'], accounts: ['Accounts', 'accounts'], control: ['Control & management', 'control'] };
