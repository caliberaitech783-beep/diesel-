// A driver by employee ID, for the page and for the save. people: [employee ID, name] from the Pulse Driver Master (and,
// on the server, the Employee Master). "cmpl 1274", "CMPL-1274" and "CMPL1274" are one ID; "1274" finds CMPL1274 when no
// one else has that number. HR counts CMPL1274, CMLL1274 and 1274 as one employee (its employeeNumber), so an ID typed
// from HR finds the person whichever way Pulse and the ERP spell it. A name is never taken for an ID: an ID has a figure.
const key = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const figures = value => key(value).replace(/\D/g, '').replace(/^0+/, ''), letters = value => key(value).replace(/\d/g, '').replace(/^(CMPL|CMLL)$/, '');

export const looksLikeId = value => /^[A-Za-z]{0,6}[\s\-/.]?\d{2,10}$/.test(String(value ?? '').trim());

// One spelling of an ID, to compare two lists by.
export const idKey = value => looksLikeId(value) ? letters(value) + figures(value) : key(value);

// The same employee number, however the company's letters are written.
export const sameId = (id, typed) => looksLikeId(id) && looksLikeId(typed) && Boolean(figures(typed)) && figures(id) === figures(typed)
  && (letters(id) === letters(typed) || !/[A-Za-z]/.test(typed));

export function personById(people, value) {
  if (!looksLikeId(value)) return null;
  const typed = key(value), exact = people.find(([id]) => key(id) === typed);
  if (exact) return { id: exact[0], name: exact[1] };
  // One person listed under both spellings is one person; two names on one number find no one.
  const near = people.filter(([id]) => sameId(id, value));
  return new Set(near.map(([, name]) => key(name))).size === 1 ? { id: near[0][0], name: near[0][1] } : null;
}
