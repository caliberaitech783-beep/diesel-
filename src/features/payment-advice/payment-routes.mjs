import express from 'express';
import { byId } from '../entries/catalog.mjs';
import { mayStartEntry } from '../entries/entry-creation.mjs';
import { paymentActor, paymentSites } from './payment-sites.mjs';

export function registerPaymentAdvice(router, { store, enabled }) {
  const gate = (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (!enabled) return response.sendStatus(404);
    if (!mayStartEntry(request.dieselActor, byId.E3)) return response.sendStatus(403);
    next();
  };
  router.get('/payment-advice/references', gate, (request, response) => {
    try {
      const actor = request.dieselActor, { location, ...query } = request.query;
      if (typeof location !== 'string' || !location) return response.json({references:store.paymentReferences(actor,query)});
      // Whatever location is chosen, the references of every site the person may pay for are listed, each with its site and location. A saved advice answers only at its own site.
      const references = [];
      let failure;
      for (const place of paymentSites(actor)) {
        try { references.push(...store.paymentReferences(paymentActor(actor, place.site), query).map(row => ({ ...row, site: place.site, siteName: place.name, location: place.location }))); }
        catch (error) { failure ??= error; }
      }
      if (!references.length && failure && query.id) throw failure;
      response.json({references});
    }
    catch(error) { response.status(422).json({error:error.message}); }
  });
  router.post('/payment-advice/preview', gate, express.json({limit:'32kb'}), (request, response) => {
    try {
      const { site, ...body } = request.body ?? {};
      const writer = typeof site === 'string' && site ? paymentActor(request.dieselActor, site) : request.dieselActor;
      if (!writer) throw Error('Choose references from a site you may prepare payments for.');
      response.json({result:store.previewPayment(writer,body)});
    }
    catch(error) { response.status(422).json({error:error.message}); }
  });
}
