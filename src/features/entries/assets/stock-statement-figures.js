// Stock Statement figures for one storage location, worked out the same way in the browser and on the server.
const round = value => Math.round((Number(value) + Number.EPSILON) * 10000) / 10000;
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const of = (storage, move) => move.site === storage.site && String(move.storage) === storage.code;

// The opening stock brought from the old software. It was never received or issued, so it counts as opening even when its
// date falls inside the period (the Dashboard follows the same rule).
const broughtIn = move => move.type === 'Opening';

// One storage over From–To: opening (everything before From, and the inventory opening), stock in, stock out and closing, in litres and rupees,
// and the movements in the period with the balance after each.
export function stockStatement(movements, storage, from, to) {
  const mine = movements.filter(move => of(storage, move));
  const sum = (list, key) => list.reduce((total, move) => total + move[key], 0);
  const before = mine.filter(move => move.date < from || (broughtIn(move) && move.date <= to));
  const during = mine.filter(move => move.date >= from && move.date <= to && !broughtIn(move));
  const ins = during.filter(move => move.qty > 0), outs = during.filter(move => move.qty < 0);
  const opening = { qty: round(sum(before, 'qty')), value: money(sum(before, 'value')) };
  const stockIn = { qty: round(sum(ins, 'qty')), value: money(sum(ins, 'value')) };
  const stockOut = { qty: round(-sum(outs, 'qty')), value: money(-sum(outs, 'value')) };
  const closing = { qty: round(opening.qty + stockIn.qty - stockOut.qty), value: money(opening.value + stockIn.value - stockOut.value) };
  let balance = opening.qty;
  const lines = during.map(move => { balance = round(balance + move.qty); return { ...move, balance }; });
  return { opening, stockIn, stockOut, closing, low: storage.min > 0 && closing.qty < storage.min, lines,
    broughtIn: before.filter(move => broughtIn(move) && move.date >= from) };
}
