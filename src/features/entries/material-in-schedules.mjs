// Material In is recorded against a posted Delivery / Diversion Schedule delivering to the chosen site. These helpers list the schedules
// a store keeper may receive against, and pick the site the Material In is filed under: the schedule's own site.
import { freightTypeName, freightTypeOf, freightTypes, inHouseTransporter } from './freight-modes.mjs';
import { canChooseRole } from './entry-access.mjs';
import { entrySiteDirectory } from './entry-sites.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { roleKey } from './review-masters.mjs';
import { mayViewEntry } from './entry-visibility.mjs';
import { breakupOf } from './assets/purchase-order-rates.js';
import { allocatedToOrder } from '../payment-advice/payment-references.mjs';
import { formatIndentNumber } from './indent-details.mjs';

const store = roleKey('Site Store');
const open = row => !['Draft','Returned','Superseded'].includes(row.status);
// The purchase order's freight terms, in the words of the Material In form.
export const materialInFreightTypes = freightTypes;

export function materialInActor(actor, site) {
  if (!canChooseRole(actor,site,store)) return null;
  return {...actor,site,profile:store,id:actor.assignments?actor.id:site+'-'+store};
}

export function materialInSites(actor) {
  const sites=actor.assignments ? actor.assignments.filter(grant=>grant.profile===store).map(grant=>grant.site)
    : entrySiteDirectory(actor).filter(row=>row.allowed!==false).map(row=>row.site);
  return [...new Set(sites)].filter(site=>materialInActor(actor,site));
}

// Every site of the Site Master, by name, whether or not this person has a schedule waiting there.
export const materialInSiteNames = actor => [...new Set(entrySiteDirectory(actor).map(row=>row.name))].sort((a,b)=>a.localeCompare(b));
// The site a schedule delivers to: its delivery location when that is a site, otherwise the site it is filed under.
export function receivingSite(schedule, actor) {
  const sites=entrySiteDirectory(actor), named=name=>sites.find(row=>canonicalSite(row.name)===canonicalSite(name)||canonicalSite(row.site)===canonicalSite(name));
  return (named(schedule.data?.deliveryLocation)??named(schedule.site))?.name??schedule.site;
}

// What the form takes from a schedule and its purchase order: only what a Material In needs.
export function scheduleDetails(schedule, rows) {
  const po=rows.find(row=>row.id===schedule.data?.po&&row.type==='E2');
  return { id:schedule.id, site:schedule.site, number:schedule.number||'Draft', day:schedule.data?.deliveryDate??schedule.day,
    litres:Number(schedule.result?.litres??schedule.data?.litres)||0, order:schedule.result?.order??po?.number??'',
    party:schedule.result?.supplier??po?.data?.supplier??'', material:schedule.data?.item??'',
    vehicle:schedule.result?.vehicle??schedule.data?.vehicleNo??'', // The transporter is the purchase order's (its Account Master name), then its schedule's.
    transporter:[po?.data?.transporter,schedule.data?.transporter].map(value=>String(value??'').trim()).find(Boolean)??'', transporterFromOrder:Boolean(String(po?.data?.transporter??'').trim()),
    freightType:po?.data?.basis?freightTypeName(po.data):'', deliveryLocation:schedule.data?.deliveryLocation??'', rates:orderRates(po), poDelivery:po?.data?.deliveryDate??'' };
}

// The purchase order's rate components per litre, named as the Material In compares them with the invoice.
export function orderRates(po) {
  const rows=new Map(breakupOf(po?.data?.rateBreakup).map(row=>[row.label,Number(row.rate)]));
  if (!rows.has('Basic rate')) return null;
  const figure=label=>Number.isFinite(rows.get(label))?rows.get(label):0;
  return { rateBasic:Math.round((figure('Basic rate')-figure('Less: Discount on Basic price'))*1e5)/1e5, rateExcise:figure('Excise duty'),
    rateAddlExcise:figure('Additional Excise duty'), rateSpecial:figure('Special Additional Excise duty'), rateAid:figure('AID'), rateCst:figure('VAT') };
}

const plate=value=>String(value??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
// The Delivery / Diversion Schedules a vehicle on an invoice may be received against, at any site, each with the site it delivers to.
// Material In waits for the money: a purchase order's tanker is taken in only after a payment against that order is
// confirmed on a Payment advice (of any site). A Material In already posted keeps its schedule.
export const gateLock = { on: true };
export function paymentHold(schedule, rows, recordId) {
  if (!gateLock.on) return '';
  const order=rows.find(row=>row.type==='E2'&&row.id===schedule.data?.po);
  if (!order || rows.some(row=>row.id===recordId&&row.type==='E18'&&row.status==='Posted'&&row.data?.ds===schedule.id)) return '';
  return allocatedToOrder(rows.filter(row=>row.type==='E3'&&row.status==='Posted'),order.id)>0?''
    :'Payment for purchase order '+formatIndentNumber(order.number)+' is not made yet. Material In opens after the payment is confirmed on its Payment advice.';
}

export function materialInMatches(actor, rows, {vehicle,day,recordId,savedSite}={}) {
  if (!plate(vehicle)) return [];
  return materialInSiteNames(actor).flatMap(site=>materialInSchedules(actor,rows,{site,day,recordId,savedSite})
    .filter(row=>row.selectable&&plate(row.vehicle)===plate(vehicle)).map(row=>({...row,receivingSite:site})));
}

export function materialInSchedules(actor, rows, {site,day,recordId,savedSite}={}) {
  const sites=new Set(materialInSites(actor));
  return rows.filter(row=>row.type==='E4'&&row.rev>0&&row.status!=='Superseded'&&sites.has(row.site)&&canonicalSite(receivingSite(row,actor))===canonicalSite(site)
    &&mayViewEntry(row,materialInActor(actor,row.site))).map(schedule=>{
    const received=rows.some(row=>row.type==='E18'&&row.id!==recordId&&row.data?.ds===schedule.id&&open(row));
    const reason=schedule.status!=='Posted'?'This Delivery / Diversion Schedule is '+schedule.status.toLowerCase()+'.'
      :schedule.day>day?'This Delivery / Diversion Schedule is dated after the Material In date.'
      :savedSite&&schedule.site!==savedSite?'A saved Material In must use a Delivery / Diversion Schedule of its own site.'
      :received?'Material In is already recorded for this Delivery / Diversion Schedule.':paymentHold(schedule,rows,recordId);
    return {...scheduleDetails(schedule,rows),selectable:!reason,reason};
  }).sort((a,b)=>String(b.day).localeCompare(String(a.day))||a.number.localeCompare(b.number));
}

export function materialInSelection(actor, rows, {ds,site,day,recordId,savedSite}) {
  const schedule=rows.find(row=>row.id===ds&&row.type==='E4');
  if (!schedule || !materialInActor(actor,schedule.site)) throw Error('Choose a Delivery / Diversion Schedule from a permitted site.');
  const selected=materialInSchedules(actor,rows,{site:site||receivingSite(schedule,actor),day,recordId,savedSite}).find(row=>row.id===ds);
  if (!selected) throw Error('Choose a Delivery / Diversion Schedule delivering to the selected site.');
  if (!selected.selectable) throw Error(selected.reason);
  return materialInActor(actor,schedule.site);
}

// The Landed Rate of a purchase order in ₹ per litre: the rate on its form, or what an earlier order worked out.
export function orderLandedRate(order) {
  const rate=Number(order?.data?.rateAfter??order?.result?.landedRate??(order?.result?.rate?order.result.rate/1000:NaN));
  return rate>0?Math.round(rate*1e5)/1e5:'';
}
// Material In/Gate Entry numbers of a site that no GRN has received yet, for the GRN's Material In No. list.
export function materialInNumbers(actor, rows, {site,recordId}={}) {
  const sites=new Set(materialInSites(actor)), key=canonicalSite(site??'');
  const used=new Set(rows.filter(row=>row.type==='E7'&&row.id!==recordId&&row.data?.materialIn&&open(row)).map(row=>row.data.materialIn));
  return rows.filter(row=>row.type==='E18'&&row.status==='Posted'&&sites.has(row.site)&&!used.has(row.number)).filter(row=>{
    const schedule=rows.find(item=>item.id===row.data?.ds&&item.type==='E4');
    return canonicalSite(row.result?.site??row.data?.receivingSite??(schedule?receivingSite(schedule,actor):row.site))===key;
  }).map(row=>{
    const d=row.data??{}, r=row.result??{}, order=rows.find(item=>item.id===r.orderId&&item.type==='E2'), schedule=rows.find(item=>item.id===d.ds&&item.type==='E4');
    // The transporter comes from the purchase order first (its Account Master code), then its schedule, then the gate entry.
    // What a GRN can take over from the Material In/Gate Entry and its purchase order.
    return {number:row.number,day:row.day,schedule:r.schedule??'',party:r.party??'',vehicle:r.vehicle??'',
      orderId:r.orderId??'',order:r.order??'',transporter:[order?.data?.transporter,schedule?.data?.transporter,d.transporter].map(value=>String(value??'').trim()).map(value=>value===inHouseTransporter.code?inHouseTransporter.name:value).find(Boolean)??'',driverName:d.driverName??'',lrNo:d.lrNo??'',lrDate:d.lrDate??'',
      freightType:(d.freightType?freightTypeOf(d.freightType):'')||(order?.data?.basis?freightTypeName(order.data):''),
      freightRate:order?.data?.freightRate??'',landedRate:orderLandedRate(order),invoiceNo:d.invoiceNo??'',invoiceDate:d.invoiceDate??'',invoiceTime:invoiceTime(d.dispatchAt),invoiceAmount:d.invoiceAmount??'',
      invoiceLitres:Number(d.invoiceQty)>0?Number(d.invoiceQty):d.invoiceKl?Math.round(d.invoiceKl*100000)/100:r.litres??'',loadingDensity:d.loadingDensity??'',loadingTemperature:d.loadingTemperature??'',
      invoiceFiles:(Array.isArray(d.invoiceFile)?d.invoiceFile:[]).filter(file=>file?.id).map(file=>({id:file.id,name:file.name??'Invoice'}))};
  })
    .sort((a,b)=>b.number.localeCompare(a.number));
}

// The invoice time, from the invoice's dispatch date and time ("17-12-2026 08:30 PM" or "17-12-2026 20:30"), as HH:MM.
export function invoiceTime(text) {
  const found=/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i.exec(String(text??''));
  if (!found) return '';
  let hour=Number(found[1]); const half=found[3]?.toUpperCase();
  if (half==='PM'&&hour<12) hour+=12; if (half==='AM'&&hour===12) hour=0;
  return hour<24&&Number(found[2])<60?String(hour).padStart(2,'0')+':'+found[2]:'';
}
