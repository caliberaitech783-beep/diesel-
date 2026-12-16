import express from 'express';
import { OpeningStockError } from './opening-stock.mjs';
import { openingStockPage } from './opening-stock-page.mjs';

export function registerOpeningStock(router,store,mastersFor) {
  const page = (req,res,error,draft) => {
    const actor=req.dieselActor;
    res.status(error?.status??200).send(openingStockPage(actor,mastersFor(actor.site),store.get(actor.site),error?.message,draft));
  };
  const body = express.urlencoded({extended:false,limit:'32kb'});
  // The rate is typed per litre and kept per KL.
  const perKl = input => { const litre = input?.openingRateLitre; return litre === undefined || litre === '' ? input : { ...input, openingRate: String(Math.round(Number(litre) * 1000 * 1e4) / 1e4) }; };
  const list = value => Array.isArray(value)?value:value===undefined?[]:[value];
  router.get('/opening-stock',(req,res)=>page(req,res));
  router.post('/opening-stock',body,(req,res,next)=>{
    const input=perKl(req.body??{});
    const amounts=list(input.litres), codes=list(input.code);
    const draft={...input,readings:codes.map((code,index)=>({code,litres:amounts[index]}))};
    try {
      if(amounts.length!==codes.length) throw new OpeningStockError('Enter one measurement for each storage location.');
      store.submit(req.dieselActor,draft);
      res.redirect(303,'/entries/opening-stock');
    } catch(error) { if(error instanceof OpeningStockError) page(req,res,error,draft); else next(error); }
  });
  router.post('/opening-stock/approve',body,(req,res,next)=>{
    try {
      store.approve(req.dieselActor,req.body?.revision);
      res.redirect(303,'/entries/opening-stock');
    } catch(error) { if(error instanceof OpeningStockError) page(req,res,error); else next(error); }
  });
  router.post('/opening-stock/valuation',body,(req,res,next)=>{
    try {
      store.submitRate(req.dieselActor,perKl(req.body??{}));
      res.redirect(303,'/entries/opening-stock');
    } catch(error) { if(error instanceof OpeningStockError) page(req,res,error,req.body); else next(error); }
  });
  router.post('/opening-stock/valuation/approve',body,(req,res,next)=>{
    try {
      store.approveRate(req.dieselActor,req.body?.revision);
      res.redirect(303,'/entries/opening-stock');
    } catch(error) { if(error instanceof OpeningStockError) page(req,res,error); else next(error); }
  });
}
