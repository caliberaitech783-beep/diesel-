// Pulse usernames the owner has given full access to Diesel, in addition to the logins listed in the
// DIESEL_ALLOWED_PULSE_LOGINS app setting. They are administrators: every site's Master Data, any master record,
// and the indent and purchase order approver lists.
// Naresh Pittalwar, Prahlad Singh and Pratik Bisen were added by the owner on 1 January 2027. An administrator still cannot
// do the Treasury step on a payment advice they made or approved (treasury-people.mjs).
// Praful Gunde's username is written both ways, so both are listed.
export const fullAccessLogins = ['suyogpatil', 'praful', 'prafulgunde', 'nareshpittalwar', 'prahladsingh', 'pratikbisen'];
