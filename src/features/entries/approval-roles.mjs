import { entryRole } from './review-masters.mjs';

export function mayApproveEntry(doc, actor) {
  return doc.status === 'Awaiting approval' && doc.site === actor.site && doc.maker !== actor.id && !ownPayment(doc, actor)
    && doc.result.approvals?.[doc.stage] === entryRole(actor);
}

// The person who saved a payment advice never approves it, whichever site or role they switch to (matched by Pulse login).
export const ownPayment = (doc, actor) => doc.type === 'E3' && Boolean(doc.makerLogin) && doc.makerLogin === String(actor?.login ?? '').trim().toLowerCase();
