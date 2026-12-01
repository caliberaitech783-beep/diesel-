// Material In is recorded against a posted Delivery Schedule of the chosen location. These helpers list the schedules
// a store keeper may receive against, and pick the site the Material In is filed under: the schedule's own site.
import { canChooseRole } from './entry-access.mjs';
import { entrySiteDirectory } from './entry-sites.mjs';
import { scheduleLocation } from './delivery-schedule-orders.mjs';
import { roleKey } from './review-masters.mjs';
import { mayViewEntry } from './entry-visibility.mjs';

const store = roleKey('Site Store');
const open = row => !['Draft','Returned','Superseded'].includes(row.status);
// The purchase order's freight terms, in the words of the Material In form.
export const materialInFreightTypes = ['To Pay','Paid','To Be Billed','Included in Invoice'];
const freightOf = basis => ({ 'Ex-depot':'To Pay', Delivered:'Paid', 'To Bill':'To Be Billed' })[basis] ?? '';

export function materialInActor(actor, site) {
  if (!canChooseRole(actor,site,store)) return null;
  return {...actor,site,profile:store,id:actor.assignments?actor.id:site+'-'+store};
}

export function materialInSites(actor) {
  const sites=actor.assignments ? actor.assignments.filter(grant=>grant.profile===store).map(grant=>grant.site)
    : entrySiteDirectory(actor).filter(row=>row.allowed!==false).map(row=>row.site);
  return [...new Set(sites)].filter(site=>materialInActor(actor,site));
}

export const materialInLocations = actor => [...new Set(materialInSites(actor).map(scheduleLocation))];

// What the form takes from a schedule and its purchase order: only what a Material In needs.
export function scheduleDetails(schedule, rows) {
  const po=rows.find(row=>row.id===schedule.data?.po&&row.type==='E2');
  return { id:schedule.id, site:schedule.site, number:schedule.number||'Draft', day:schedule.data?.deliveryDate??schedule.day,
    litres:Number(schedule.result?.litres??schedule.data?.litres)||0, order:schedule.result?.order??po?.number??'',
    party:schedule.result?.supplier??po?.data?.supplier??'', material:schedule.data?.item??'',
    vehicle:schedule.result?.vehicle??schedule.data?.vehicleNo??'', transporter:schedule.data?.transporter??'',
    freightType:freightOf(po?.data?.basis), deliveryLocation:schedule.data?.deliveryLocation??'' };
}

export function materialInSchedules(actor, rows, {location,day,recordId,savedSite}={}) {
  const sites=new Set(materialInSites(actor));
  return rows.filter(row=>row.type==='E4'&&row.rev>0&&sites.has(row.site)&&(row.data?.location??scheduleLocation(row.site))===location
    &&mayViewEntry(row,materialInActor(actor,row.site))).map(schedule=>{
    const received=rows.some(row=>row.type==='E18'&&row.id!==recordId&&row.data?.ds===schedule.id&&open(row));
    const reason=schedule.status!=='Posted'?'This Delivery Schedule is '+schedule.status.toLowerCase()+'.'
      :schedule.day>day?'This Delivery Schedule is dated after the Material In date.'
      :savedSite&&schedule.site!==savedSite?'A saved Material In must use a Delivery Schedule of its own site.'
      :received?'Material In is already recorded for this Delivery Schedule.':'';
    return {...scheduleDetails(schedule,rows),selectable:!reason,reason};
  }).sort((a,b)=>String(b.day).localeCompare(String(a.day))||a.number.localeCompare(b.number));
}

export function materialInSelection(actor, rows, {ds,location,day,recordId,savedSite}) {
  const schedule=rows.find(row=>row.id===ds&&row.type==='E4');
  if (!schedule || !materialInActor(actor,schedule.site)) throw Error('Choose a Delivery Schedule from a permitted site.');
  const chosen=location||schedule.data?.location||scheduleLocation(schedule.site);
  const selected=materialInSchedules(actor,rows,{location:chosen,day,recordId,savedSite}).find(row=>row.id===ds);
  if (!selected) throw Error('Choose a Delivery Schedule belonging to the selected location.');
  if (!selected.selectable) throw Error(selected.reason);
  return materialInActor(actor,schedule.site);
}
