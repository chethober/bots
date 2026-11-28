import assert from 'node:assert/strict';
import { parseAdd, parseCommand, parseSettle, parseShareReply, readMention, readValue } from '../tgcloud/lib/parse.js';

assert.deepEqual(parseCommand('/add@chthgpbot 5 x', 'chthgpbot'), { cmd: 'add', args: '5 x' });
assert.equal(parseCommand('/add@otherbot 5', 'chthgpbot'), null);
assert.equal(parseCommand('hello', 'chthgpbot'), null);
assert.deepEqual(parseCommand('/WARN', 'chthgpbot'), { cmd: 'warn', args: '' });

assert.deepEqual(readMention('@Ann=30'), { ref: { type: 'user', username: 'ann' }, value: '30' });
assert.deepEqual(readMention('@#42'), { ref: { type: 'id', id: 42 }, value: null });
assert.deepEqual(readMention('@me'), { ref: { type: 'me' }, value: null });
assert.equal(readMention('dinner'), null);
assert.deepEqual(readValue('40%', 2), { kind: 'percent', value: 4000 });
assert.deepEqual(readValue('2x', 2), { kind: 'shares', value: 2 });
assert.deepEqual(readValue('12.5', 2), { kind: 'amount', value: 1250 });

const plain = parseAdd('60 Dinner out', 2);
assert.equal(plain.amount, 6000);
assert.equal(plain.title, 'Dinner out');
assert.deepEqual(plain.entries, []);
const exact = parseAdd('90 Taxi @ann=30 @bob=60', 2);
assert.equal(exact.kind, 'amount');
assert.equal(exact.entries.length, 2);
assert.equal(parseAdd('90 Taxi @ann=30 @bob=40%', 2).error.code, 'mixed');
assert.equal(parseAdd('', 2).error.code, 'usage');
assert.equal(parseAdd('abc', 2).error.code, 'bad_amount');
assert.deepEqual(parseAdd('60 Dinner paid=@bob', 2).paidBy, { type: 'user', username: 'bob' });
assert.equal(parseShareReply('@ann=2x @bob=1x', 2).kind, 'shares');
assert.equal(parseShareReply('hello', 2).error.code, 'usage_custom');
assert.equal(parseSettle('@ann 20', 2).amount, 2000);
assert.equal(parseSettle('@ann', 2).amount, null);
console.log('ok: parse');
