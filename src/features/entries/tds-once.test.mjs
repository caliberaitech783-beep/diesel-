import test from 'node:test';
import assert from 'node:assert/strict';
import { passFigures } from './assets/supplier-bill-figures.js';
import { advanceTaxed } from './supplier-bills.mjs';
import { advanceTdsVoucher } from './bill-vouchers.mjs';

// The worked example agreed for TDS 194Q at 0.1%, once per purchase order, on the basic value, to the nearest rupee.
test('TDS once per PO: an advance taxed on the basic typed for it, the bill only on the basic left over', () => {
  const order = { id: 'po1', type: 'E2', number: 'CMLL/POD/MOB/26-27/00009' };
  const advance = { id: 'pa1', type: 'E3', status: 'Posted', number: 'CMLL/PA/MOB/26-27/00012', data: {},
    result: { tdsBasic: 2500000, tds: 2500, tdsAdvance: true, supplier: 'RELIANCE INDUSTRIES LTD(BG)', allocations: [{ kind: 'Order', po: 'po1', amount: 3000000 }] } };
  const taxed = advanceTaxed(order, [order, advance]);
  assert.deepEqual(taxed, { left: 2500000, advances: [{ number: 'CMLL/PA/MOB/26-27/00012', basic: 2500000 }] });
  const pass = passFigures({ base: 3500000, pb: 4130000 }, { tdsPercent: 0.1, taxed: taxed.left });
  assert.deepEqual([pass.tdsOn, pass.taxedBefore, pass.tds, pass.net], [1000000, 2500000, 1000, 4129000], '₹ 2,500 on the advance + ₹ 1,000 on the bill = ₹ 3,500');
  // A later bill on the same PO uses only what the earlier bill left.
  const first = { id: 'b1', type: 'E8', status: 'Posted', result: { tdsPo: 'po1', taxedBefore: 2500000 } };
  assert.equal(advanceTaxed(order, [order, advance, first]).left, 0);
  assert.equal(passFigures({ base: 100, pb: 118 }, { tdsPercent: 0.1, taxed: 500 }).tds, 0, 'never below nil');
  assert.equal(passFigures({ base: 957500, pb: 1 }, { tdsPercent: 0.1 }).tds, 958, '₹ 957.50 rounds up to ₹ 958');
});

test('an advance’s TDS is booked when Treasury confirms: Supplier Dr, TDS 194Q payable Cr', () => {
  const made = advanceTdsVoucher({ id: 'pa1', site: 'Majri', day: '2026-12-16', number: 'CMLL/PA/MOB/26-27/00012', data: { location: 'CMPL Nagpur', tdsNature: 'TDS ON PURCHASE 194Q' },
    result: { tdsAdvance: true, tds: 2500, tdsBasic: 2500000, supplier: 'RELIANCE INDUSTRIES LTD(BG)', utr: 'UTR12345', paymentDate: '2026-12-16' } }, []);
  assert.deepEqual(made.data.lines.map(line => [line.side, line.account, line.amount]), [['Dr', 'RELIANCE INDUSTRIES LTD(BG)', 2500], ['Cr', 'TDS 194Q PURCHASE OF GOODS PAYABLE', 2500]]);
  assert.match(made.data.narration, /advance payment CMLL\/PA\/MOB\/26-27\/00012 on basic ₹ 2500000\.00 · UTR UTR12345/);
  assert.equal(advanceTdsVoucher({ result: { tds: 2500 } }), null, 'only an advance');
});
