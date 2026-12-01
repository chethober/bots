// The bot with a dead database (tgcloud answering every query with "Sqlite error"): sign-in,
// approve/deny, linking and blocking still work through CHTH ID; the language falls back to the
// person's Telegram language; only the conveniences (remembered language, clean chat, counters)
// are lost, and the hub's stats say the database is down instead of reporting zeros.
import assert from 'node:assert/strict';
import { state } from './sdk-fake.mjs';
import { ANN, BOB, blocked, buttonsOf, calledId, calls, press, privateChat, resetId, route, say, texts } from './harness.mjs';
import { counterValues, userTotals } from '../tgcloud/lib/stats.js';

state.dbDown = true;
const warned = [];
const warn = console.warn;
console.warn = (...a) => { warned.push(a.join(' ')); };

const run = async (name, fn) => { resetId(); await fn(); console.log(`  ok ${name}`); };
const said = (re) => assert.match(texts().join('\n'), re);
const on = (u) => ({ message_id: 900, chat: privateChat(u), date: 0 });
const edits = () => calls('editMessageText');
const errorToasts = () => calls('answerCallbackQuery').filter((a) => /isn't reachable|try again/i.test(a.text ?? ''));

try {
  await run('login: the card, approve and deny all work without the database', async () => {
    route('start', () => ({ ok: true, kind: 'login', host: 'chth.cafe', code: 'K7M', device: 'Chrome on Windows', verified: false }));
    route('approve', () => ({ ok: true, host: 'chth.cafe' }));
    await say(ANN, '/start login_abc123XYZ');
    const card = calls('sendMessage').at(-1);
    assert.match(card.text, /Sign in to chth\.cafe\?/);
    assert.match(card.text, /<code>K7M<\/code>/);
    assert.deepEqual(buttonsOf(card).map((b) => b.callback_data), ['ap:login:y:abc123XYZ', 'ap:login:n:abc123XYZ']);
    assert.equal(calledId('start').length, 1);

    await press(ANN, 'ap:login:y:abc123XYZ', on(ANN));
    assert.equal(calledId('approve')[0].body.approve, true);
    assert.match(edits().at(-1).text, /Approved\. You're signed in to chth\.cafe/);
    assert.equal(errorToasts().length, 0);

    await press(ANN, 'ap:login:n:abc123XYZ', on(ANN));
    assert.equal(calledId('approve')[1].body.approve, false);
    assert.match(edits().at(-1).text, /Denied/);
  });

  await run('link: confirming Telegram linking works without the database', async () => {
    route('start', () => ({ ok: true, kind: 'link', account: 'Aria', identities: ['Google · a***@gmail.com'] }));
    route('approve', () => ({ ok: true, account: 'Aria' }));
    await say(ANN, '/start link_tok123456');
    assert.match(calls('sendMessage').at(-1).text, /Link this Telegram to your CHTH account\?/);
    await press(ANN, 'ap:link:y:tok123456', on(ANN));
    assert.equal(calledId('approve')[0].body.approve, true);
    assert.match(edits().at(-1).text, /Telegram is linked to Aria/);
    assert.equal(errorToasts().length, 0);
  });

  await run('language: the Telegram language is used, a picked one is not remembered', async () => {
    await say(BOB, '/start');
    said(/سلام Bob/);
    await press(BOB, 'lang:en', on(BOB));
    said(/Hi Bob/);
    assert.equal(errorToasts().length, 0);
    await say(BOB, '/start');
    said(/سلام Bob/);
  });

  await run('home and plain messages still answer', async () => {
    await say(ANN, 'hello there');
    said(/Hi Ann/);
  });

  await run('blocking is still passed to id', async () => {
    route('reach', () => ({ ok: true }));
    await blocked(ANN, 'kicked');
    assert.deepEqual(calledId('reach')[0].body, { user: { id: ANN.id }, blocked: true });
  });

  await run('every failed query is logged, and the hub stats fail loudly', async () => {
    assert.ok(warned.some((w) => /db unavailable getSetting.*Sqlite error/.test(w)));
    assert.ok(warned.some((w) => /db unavailable touchUser/.test(w)));
    assert.ok(warned.some((w) => /db unavailable bump approved/.test(w)));
    await assert.rejects(counterValues(), /Sqlite error/);
    await assert.rejects(userTotals(), /Sqlite error/);
  });
} finally {
  console.warn = warn;
}

console.log('ok: nodb');
