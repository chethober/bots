// Notification templates: every type renders in every language with a Mute button, escapes what
// it is given, refuses urls that are not https and scopes that don't fit the type; deliver()
// remembers who blocked the bot; the optional outbox drain reports what it sent.
import assert from 'node:assert/strict';
import { state } from './sdk-fake.mjs';
import { LOCALES } from '../tgcloud/lib/i18n.js';
import { TYPES, deliver, mutedMarkup, render, safeUrl } from '../tgcloud/lib/notify.js';
import { drain } from '../tgcloud/lib/outbox.js';
import tick from '../tgcloud/endpoints/tick.js';
import { counterValues } from '../tgcloud/lib/stats.js';
import { idCalls, resetId, route, calledId } from './harness.mjs';

const SAMPLES = {
  'shop.order_paid': ['shop_buyer', { order: '#1042', total: '12 USDT', url: 'https://chth.shop/orders/1042' }],
  'shop.order_status': ['shop_buyer', { order: '#1042', status: 'shipped', url: 'https://chth.shop/orders/1042' }],
  'shop.seller_sale': ['shop_seller', { item: 'Poster <A3>', qty: 2, amount: '30 USDT' }],
  'shop.payout_sent': ['shop_seller', { amount: '100 USDT', dest: 'TON wallet' }],
  'gym.workout_reminder': ['gym', { routine: 'Push day', url: 'https://chth.space/log' }],
  'cafe.order_status': ['cafetx_laleh', { cafe: 'Laleh <Roastery>', order: '17', status: 'ready', url: 'https://roastery.ir/order/17' }],
  'cafe.booking_status': ['cafetx_laleh', { cafe: 'Laleh', event: 'Cupping', status: 'confirmed' }],
  'cafe.promotion': ['cafepromo_laleh', { cafe: 'Laleh', title: 'Free cookie with any latte', discount: '2 for 1' }],
  'auth.new_device': ['security', { device: 'Chrome on Windows', country: 'DE', session: 'sess_abc123' }],
  test: ['security', {}],
};
assert.deepEqual(Object.keys(SAMPLES).sort(), Object.keys(TYPES).sort(), 'every notification type has a sample');

for (const [type, [scope, data]] of Object.entries(SAMPLES)) {
  for (const l of LOCALES) {
    const m = render(l, { type, scope, data });
    assert.ok(m && m.text.length > 5, `${type}.${l} renders`);
    const rows = m.reply_markup.inline_keyboard;
    assert.equal(rows.at(-1).at(-1).callback_data, `mute:${scope}`, `${type}.${l}: the last button is Mute`);
    assert.ok(rows.at(-1).at(-1).callback_data.length <= 64);
    assert.ok(!/\{\w+\}/.test(m.text), `${type}.${l}: unfilled placeholder`);
    assert.ok(!/<(?!\/?(b|i|code)\b)/.test(m.text), `${type}.${l}: bare <`);
    for (const b of rows.flat()) assert.ok(b.callback_data ? b.callback_data.length <= 64 : b.url.startsWith('https://'), `${type}.${l}: button ok`);
  }
}
const esc = render('en', { type: 'shop.seller_sale', scope: 'shop_seller', data: SAMPLES['shop.seller_sale'][1] });
assert.match(esc.text, /<b>Poster &lt;A3&gt;<\/b> × 2 · 30 USDT/);
assert.match(render('en', { type: 'cafe.order_status', scope: 'cafetx_laleh', data: SAMPLES['cafe.order_status'][1] }).text, /<b>Laleh &lt;Roastery&gt;<\/b> · order <b>17<\/b>: ready for pickup/);
assert.match(render('fa', { type: 'cafe.order_status', scope: 'ord_8f3k9a', data: { cafe: 'x', order: '1', status: 'preparing' } }).text, /در حال آماده شدن/);

assert.equal(render('en', { type: 'shop.order_paid', scope: 'gym', data: {} }), null, 'a type can only use its own scopes');
assert.equal(render('en', { type: 'cafe.promotion', scope: 'ord_8f3k9a', data: {} }), null, 'a guest order token never carries offers');
assert.equal(render('en', { type: 'nope', scope: 'gym', data: {} }), null);
assert.equal(render('en', { type: 'gym.workout_reminder', scope: 'Gym; DROP', data: {} }), null);

for (const bad of ['http://chth.shop/x', 'javascript:alert(1)', 'https://', 'https://a b.c', 'https://x.com/<script>', `https://x.com/${'a'.repeat(600)}`, 42, null]) assert.equal(safeUrl(bad), null, String(bad));
for (const good of ['https://chth.shop/orders/1', 'https://roastery.ir:8443/o?x=1&y=2', 'https://a-b.workers.dev']) assert.equal(safeUrl(good), good);
const nourl = render('en', { type: 'shop.order_status', scope: 'shop_buyer', data: { order: '1', status: 'shipped', url: 'http://x.com' } });
assert.equal(nourl.reply_markup.inline_keyboard.length, 1, 'a bad url only drops its own button');

const muted = mutedMarkup('en', 'shop_buyer', render('en', { type: 'shop.order_status', scope: 'shop_buyer', data: SAMPLES['shop.order_status'][1] }).reply_markup.inline_keyboard);
assert.deepEqual(muted.inline_keyboard.flat().map((b) => b.callback_data ?? 'url'), ['url', 'unmute:shop_buyer', 'notif']);

// deliver
state.calls.length = 0;
assert.deepEqual(await deliver({ to: 77, type: 'gym.workout_reminder', scope: 'gym', data: { routine: 'Legs' } }), { ok: true });
const sent = state.calls.find((c) => c.method === 'sendMessage');
assert.equal(sent.params.chat_id, 77);
assert.equal(sent.params.parse_mode, 'HTML');
assert.deepEqual(await deliver({ to: -5, type: 'test', scope: 'gym' }), { ok: false, error: 'invalid' });
assert.deepEqual(await deliver({ to: 77, type: 'shop.order_paid', scope: 'gym' }), { ok: false, error: 'invalid' });
state.fail.sendMessage = 'Forbidden: bot was blocked by the user';
assert.deepEqual(await deliver({ to: 78, type: 'test', scope: 'security' }), { ok: false, error: 'blocked' });
delete state.fail.sendMessage;
const c = await counterValues();
assert.equal(c.delivered, 1);
assert.equal(c.blocked, 1);

// the optional pull path
resetId();
assert.deepEqual(await drain(), { claimed: 0, sent: 0, failed: 0 }, 'id without an outbox: nothing happens');
resetId();
route('outbox.claim', () => ({ ok: true, jobs: [
  { id: 'j1', to: 80, type: 'test', scope: 'security' },
  { id: 'j2', to: 81, type: 'bogus', scope: 'gym' },
] }));
route('outbox.ack', () => ({ ok: true }));
assert.deepEqual(await drain(), { claimed: 2, sent: 1, failed: 1 });
assert.deepEqual(calledId('outbox.ack')[0].body.results, [{ id: 'j1', ok: true }, { id: 'j2', ok: false, error: 'invalid' }]);
await assert.rejects(() => tick({}, { initData: { user: { id: 1 } } }), /Not available/);
assert.deepEqual(await tick({}, {}), { claimed: 2, sent: 1, failed: 1 });
assert.equal(idCalls.filter((x) => x.name === 'outbox.claim').length, 2);
console.log('ok: notify');
