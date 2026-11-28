// The arithmetic of splitting and settling: equal and weighted shares that always add up to the
// amount, balances from a ledger, and the debts that settle them. Pure module, integers only.
//
// An expense row is { kind, amount, payerId, shares: [[userId, amount], …] }. A settlement is the
// same shape: the payer is the debtor, its one share is the creditor, so it moves the balances
// exactly as the money moved.

const byId = (a, b) => a - b;

/**
 * Splits `amount` equally between `userIds`. The leftover minor units (amount % n) go one each to
 * the first people in id order, starting `offset` places in, so no one is always the one who pays
 * the extra cent: the caller passes the expense's number.
 */
export function splitEqual(amount, userIds, offset = 0) {
  const ids = [...new Set(userIds)].sort(byId);
  if (!ids.length) return [];
  const base = Math.floor(amount / ids.length);
  const rest = amount - base * ids.length;
  const start = ((offset % ids.length) + ids.length) % ids.length;
  return ids.map((id, i) => [id, base + ((i - start + ids.length) % ids.length < rest ? 1 : 0)]);
}

/**
 * Splits `amount` by weights ([[userId, weight], …], positive integers) with the largest-remainder
 * method: every share is the floor of its exact part, and the leftover units go to the biggest
 * fractions (ties: the earlier entry). The shares add up to `amount` exactly.
 */
export function splitWeighted(amount, entries) {
  const total = entries.reduce((s, [, w]) => s + BigInt(w), 0n);
  if (!entries.length || total <= 0n) return [];
  const parts = entries.map(([id, w], i) => {
    const exact = BigInt(amount) * BigInt(w);
    return { id, i, floor: exact / total, frac: exact % total };
  });
  let left = BigInt(amount) - parts.reduce((s, p) => s + p.floor, 0n);
  const order = [...parts].sort((a, b) => (a.frac === b.frac ? a.i - b.i : a.frac > b.frac ? -1 : 1));
  for (const p of order) {
    if (left <= 0n) break;
    p.floor += 1n;
    left -= 1n;
  }
  return parts.map((p) => [p.id, Number(p.floor)]);
}

/**
 * The shares of an expense from what was typed or picked.
 *   kind null      → equal between `entries` (their values are ignored)
 *   kind 'amount'  → each value is that person's amount; one entry may leave its value null and
 *                    gets the rest; the amounts must add up to `amount`
 *   kind 'percent' → values are hundredths of a percent and must add up to 100%
 *   kind 'shares'  → values are weights (2 shares to one, 1 to another)
 * → { shares } or { error: { code, vars } }
 */
export function buildShares({ amount, kind, entries, offset = 0 }) {
  if (!entries.length) return { error: { code: 'nobody' } };
  const ids = entries.map((e) => e.id);
  if (new Set(ids).size !== ids.length) return { error: { code: 'duplicate' } };
  if (!kind) return { shares: splitEqual(amount, ids, offset) };
  if (kind === 'amount') {
    const open = entries.filter((e) => e.value == null);
    if (open.length > 1) return { error: { code: 'missing_amount' } };
    const given = entries.reduce((s, e) => s + (e.value ?? 0), 0);
    if (open.length === 1) {
      const rest = amount - given;
      if (rest <= 0) return { error: { code: 'sum', vars: { sum: given, amount } } };
      open[0].value = rest;
    } else if (given !== amount) {
      return { error: { code: 'sum', vars: { sum: given, amount } } };
    }
    return { shares: entries.map((e) => [e.id, e.value]).sort((a, b) => byId(a[0], b[0])) };
  }
  if (entries.some((e) => !(e.value > 0))) return { error: { code: 'missing_amount' } };
  if (kind === 'percent') {
    const sum = entries.reduce((s, e) => s + e.value, 0);
    if (sum !== 10000) return { error: { code: 'percent', vars: { sum } } };
  }
  return { shares: splitWeighted(amount, entries.map((e) => [e.id, e.value])).sort((a, b) => byId(a[0], b[0])) };
}

/** Net balance of everyone in a ledger: positive = is owed money, negative = owes. Zeros are dropped. */
export function balancesOf(expenses) {
  const net = new Map();
  const add = (id, v) => net.set(id, (net.get(id) ?? 0) + v);
  for (const e of expenses) {
    add(e.payerId, e.amount);
    for (const [id, v] of e.shares) add(id, -v);
  }
  for (const [id, v] of net) if (v === 0) net.delete(id);
  return net;
}

const sorted = (list) => list.sort((a, b) => b.amt - a.amt || a.id - b.id);

/**
 * The fewest-ish payments that settle a set of balances: debtors that owe exactly what a creditor
 * is owed are paired first (one payment each), then the biggest debtor pays the biggest creditor
 * until everything is even. Greedy, so it isn't always the absolute minimum, but never more than
 * (people - 1) payments. → [{ from, to, amount }]
 */
export function simplify(net) {
  const debtors = [];
  const creditors = [];
  for (const [id, v] of net) {
    if (v < 0) debtors.push({ id, amt: -v });
    else if (v > 0) creditors.push({ id, amt: v });
  }
  sorted(debtors);
  sorted(creditors);
  const out = [];
  for (let i = 0; i < debtors.length;) {
    const j = creditors.findIndex((c) => c.amt === debtors[i].amt);
    if (j < 0) { i++; continue; }
    out.push({ from: debtors[i].id, to: creditors[j].id, amount: debtors[i].amt });
    debtors.splice(i, 1);
    creditors.splice(j, 1);
  }
  while (debtors.length && creditors.length) {
    sorted(debtors);
    sorted(creditors);
    const d = debtors[0];
    const c = creditors[0];
    const amount = Math.min(d.amt, c.amt);
    out.push({ from: d.id, to: c.id, amount });
    d.amt -= amount;
    c.amt -= amount;
    if (d.amt === 0) debtors.shift();
    if (c.amt === 0) creditors.shift();
  }
  return out.sort((a, b) => b.amount - a.amount || a.from - b.from || a.to - b.to);
}

/**
 * Who owes whom, pair by pair, without rerouting: what each person's shares of the others'
 * payments add up to, with opposite debts of a pair netted. → [{ from, to, amount }]
 */
export function directDebts(expenses) {
  const owed = new Map();
  const key = (a, b) => `${a}>${b}`;
  for (const e of expenses) {
    for (const [id, v] of e.shares) {
      if (id !== e.payerId) owed.set(key(id, e.payerId), (owed.get(key(id, e.payerId)) ?? 0) + v);
    }
  }
  const out = [];
  for (const [k, v] of owed) {
    const [from, to] = k.split('>').map(Number);
    const back = owed.get(key(to, from)) ?? 0;
    if (v > back) out.push({ from, to, amount: v - back });
  }
  return out.sort((a, b) => b.amount - a.amount || a.from - b.from || a.to - b.to);
}
