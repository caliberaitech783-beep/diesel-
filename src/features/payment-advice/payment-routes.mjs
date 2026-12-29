import express from 'express';
import { byId } from '../entries/catalog.mjs';
import { mayStartEntry } from '../entries/entry-creation.mjs';
import { paymentActor, paymentSites, viewedPaymentSites } from './payment-sites.mjs';
import { treasuryOnly } from './treasury-people.mjs';
import { toPayPage, toPayRows } from './to-pay.mjs';
import { page } from '../entries/entry-shell.mjs';

export function registerPaymentAdvice(router, { store, enabled }) {
  const gate = (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (!enabled) return response.sendStatus(404);
    if (!mayStartEntry(request.dieselActor, byId.E3)) return response.sendStatus(403);
    next();
  };
  // Advance POs and passed bills to pay, across every site this person prepares payments for.
  router.get('/payment-advice/to-pay', (request, response) => {
    response.set('Cache-Control', 'no-store');
    if (!enabled) return response.sendStatus(404);
    const actor = request.dieselActor;
    // The Treasury people see what is to be paid at every site, and start nothing from here.
    const view = treasuryOnly(actor), places = view ? viewedPaymentSites(actor) : paymentSites(actor);
    if (!places.length) return response.status(403).send('Only Accounts can prepare payment advices. Ask a Diesel administrator for the Accounts role at a site.');
    const rows = toPayRows(actor, { places, listFor: site => store.list(site), dayFor: site => store.dayFor(site), referencesFor: (writer, day) => store.paymentReferences(writer, { day }) });
    const tab = request.query.tab === 'bills' ? 'bills' : 'advance';
    const advices = new Set(places.flatMap(place => store.list(place.site).filter(row => row.type === 'E3').map(row => row.id))).size;
    const heading = '<div class="register-heading"><div><p class="heading-meta">Buy</p><h1>Payment advice · To pay</h1></div></div>';
    response.send(page('Payment advice · To pay', actor, 'E3', '/entries/type/E3', toPayPage(rows, { tab, advices, view }), heading));
  });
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
