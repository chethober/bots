import assert from 'node:assert/strict';
import { balancesOf, buildShares, directDebts, simplify, splitEqual, splitWeighted } from '../tgcloud/lib/split.js';

const sum = (shares) => shares.reduce((s, [, v]) => s + v, 0);

assert.deepEqual(splitEqual(100, [3, 1, 2], 0), [[1, 34], [2, 33], [3, 33]]);
assert.deepEqual(splitEqual(100, [3, 1, 2], 1), [[1, 33], [2, 34], [3, 33]]);
assert.equal(sum(splitEqual(1001, [1, 2, 3, 4, 5, 6, 7])), 1001);
assert.deepEqual(splitEqual(5, []), []);

for (const amount of [1, 7, 100, 9999, 123457]) {
  const shares = splitWeighted(amount, [[1, 1], [2, 2], [3, 3]]);
  assert.equal(sum(shares), amount);
}
assert.deepEqual(splitWeighted(90, [[1, 1], [2, 2]]), [[1, 30], [2, 60]]);

assert.deepEqual(buildShares({ amount: 100, kind: null, entries: [] }).error, { code: 'nobody' });
assert.deepEqual(buildShares({ amount: 100, kind: null, entries: [{ id: 1 }, { id: 1 }] }).error, { code: 'duplicate' });
assert.deepEqual(buildShares({ amount: 9000, kind: 'amount', entries: [{ id: 1, value: 3000 }, { id: 2, value: null }] }).shares, [[1, 3000], [2, 6000]]);
assert.equal(buildShares({ amount: 9000, kind: 'amount', entries: [{ id: 1, value: 3000 }, { id: 2, value: 3000 }] }).error.code, 'sum');
assert.equal(buildShares({ amount: 9000, kind: 'percent', entries: [{ id: 1, value: 4000 }, { id: 2, value: 5000 }] }).error.code, 'percent');
assert.deepEqual(buildShares({ amount: 9000, kind: 'percent', entries: [{ id: 1, value: 4000 }, { id: 2, value: 6000 }] }).shares, [[1, 3600], [2, 5400]]);

const ledger = [
  { amount: 6000, payerId: 1, shares: [[1, 2000], [2, 2000], [3, 2000]] },
  { amount: 3000, payerId: 2, shares: [[1, 1000], [2, 1000], [3, 1000]] },
];
const net = balancesOf(ledger);
assert.equal(net.get(1), 3000);
assert.equal(net.has(2), false);
assert.equal([...net.values()].reduce((s, v) => s + v, 0), 0);
const pay = simplify(net);
assert.ok(pay.length <= net.size - 1);
const settled = new Map(net);
for (const p of pay) {
  settled.set(p.from, (settled.get(p.from) ?? 0) + p.amount);
  settled.set(p.to, (settled.get(p.to) ?? 0) - p.amount);
}
assert.ok([...settled.values()].every((v) => v === 0));
assert.deepEqual(directDebts([{ amount: 100, payerId: 1, shares: [[1, 50], [2, 50]] }]), [{ from: 2, to: 1, amount: 50 }]);
assert.deepEqual(directDebts([
  { amount: 100, payerId: 1, shares: [[1, 50], [2, 50]] },
  { amount: 100, payerId: 2, shares: [[1, 50], [2, 50]] },
]), []);
console.log('ok: split');
