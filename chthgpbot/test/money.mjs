import assert from 'node:assert/strict';
import { formatAmount, parseAmount, parseCurrency, decimalsFor } from '../tgcloud/lib/money.js';

const cases = [['12', 1200], ['12.5', 1250], ['12,50', 1250], ['1,200.75', 120075], ['1.200,75', 120075], ['1,200', 120000], ['۱۲٫۵', 1250], ['0.99', 99], ['1.234', 123400]];
for (const [raw, minor] of cases) assert.equal(parseAmount(raw), minor, raw);
for (const bad of ['', 'abc', '0', '-5', '12.3456', '1,2,3', '1e5']) assert.equal(parseAmount(bad), null, bad);
assert.equal(parseAmount('1500', 0), 1500);
assert.equal(parseAmount('1.5', 0), null);
assert.equal(formatAmount(123456, 2, 'EUR'), '1,234.56 EUR');
assert.equal(formatAmount(-5, 2), '-0.05');
assert.equal(formatAmount(1500, 0), '1,500');
assert.equal(decimalsFor('JPY'), 0);
assert.equal(decimalsFor('EUR'), 2);
assert.equal(parseCurrency('eur'), 'EUR');
assert.equal(parseCurrency('<b>'), null);
assert.equal(parseCurrency('too long currency'), null);
console.log('ok: money');
