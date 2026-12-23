// A driver by employee ID, for the page and for the save. people: [employee ID, name] from the Pulse Driver Master (and,
// on the server, the Employee Master). "cmpl 1274", "CMPL-1274" and "CMPL1274" are one ID; "1274" finds CMPL1274 when no
// one else has that number. A name is never taken for an ID: an ID has a figure in it.
const key = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const figures = value => key(value).replace(/\D/g, '').replace(/^0+/, ''), letters = value => key(value).replace(/\d/g, '');

export const looksLikeId = value => /^[A-Za-z]{0,6}[\s\-/.]?\d{2,10}$/.test(String(value ?? '').trim());

export function personById(people, value) {
  if (!looksLikeId(value)) return null;
  const typed = key(value), exact = people.find(([id]) => key(id) === typed);
  if (exact) return { id: exact[0], name: exact[1] };
  const number = figures(value); if (!number) return null;
  const near = people.filter(([id]) => looksLikeId(id) && figures(id) === number && (!letters(id) || !letters(value)));
  return new Set(near.map(([id]) => key(id))).size === 1 ? { id: near[0][0], name: near[0][1] } : null;
}
