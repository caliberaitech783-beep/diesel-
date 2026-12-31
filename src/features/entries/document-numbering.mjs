import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySites, siteInitials } from './entry-sites.mjs';

// Keep these names aligned with the operational entries in the Diesel workspace.
// MIN identifies the inward gate record; GRN is issued after inspection.
export const documentModuleCodes = Object.freeze({
  E1:'IND', E2:'POD', E3:'PAD', E4:'DSD', E5:'MIN', E6:'INS', E7:'GRN',
  E8:'SBM', E9:'DNF', E10A:'UTB', E10B:'TTB', E10C:'TEC', E11:'VFI',
  E12:'IST', E13:'CRN', E14:'RPP', E15:'DCR', E16:'COR', E17:'MEC', E18:'MTI', E19:'IUT', E20:'ITR', E21:'VCH', E22:'SJN', E23:'DBN', E24:'MVH', E25:'DCI',
});

const shortNames = new Map([
  ['Jayant OC','JOC'],
  ['Dudhichua OC','DOB'],
  ['Dudhichua East OC','DEO'],
  ['Majri OC','MOB'],
  ['Sasti OC','SCO'],
  ['Dhoptala OC (2nd)','DHO2'],
  ['Gauri Pauni OC (2nd)','GPO2'],
  ['Lalpeth OC','LPO'],
].map(([site,code])=>[canonicalSite(site),code]));

export function documentModuleCode(type) {
  const code=documentModuleCodes[type];
  if (!code) throw Error('No document number code is configured for '+type+'.');
  return code;
}

export function documentLocationCode(site) {
  const key=canonicalSite(entrySites.find(row=>canonicalSite(row.site)===canonicalSite(site)||
    canonicalSite(row.name)===canonicalSite(site))?.name ?? site);
  return shortNames.get(key) ?? siteInitials(site);
}

export function documentNumberLabel(type,site,financialYear) {
  const location=documentLocationCode(site);
  if (!location) throw Error('Choose a site with a valid location code.');
  return ['CMLL',documentModuleCode(type),location,financialYear].join('/');
}
