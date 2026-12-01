import express from 'express';
import { byId } from '../entries/catalog.mjs';
import { mayStartEntry } from '../entries/entry-creation.mjs';

export function registerPaymentAdvice(router, { store, enabled }) {
  const gate = (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (!enabled) return response.sendStatus(404);
    if (!mayStartEntry(request.dieselActor, byId.E3)) return response.sendStatus(403);
    next();
  };
  router.get('/payment-advice/references', gate, (request, response) => {
    try { response.json({references:store.paymentReferences(request.dieselActor,request.query)}); }
    catch(error) { response.status(422).json({error:error.message}); }
  });
  router.post('/payment-advice/preview', gate, express.json({limit:'32kb'}), (request, response) => {
    try { response.json({result:store.previewPayment(request.dieselActor,request.body)}); }
    catch(error) { response.status(422).json({error:error.message}); }
  });
}
