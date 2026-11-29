// End-to-end flows against the in-memory SDK and a scripted CHTH ID: every module through the
// real handlers. The consent rule is checked throughout: nothing is turned on by signing in, by
// opening a link, or without a tap, and every notification can be muted in one tap.
import assert from 'node:assert/strict';
import { state } from './sdk-fake.mjs';
import {
  ANN, BOB, blocked, buttonsOf, calledId, calls, findButton, idCalls, lastSend, lastText, press, privateChat, resetId, route, say, texts,
} from './harness.mjs';
import { counterValues } from '../tgcloud/lib/stats.js';

const run = async (name, fn) => { resetId(); await fn(); console.log(`  ok ${name}`); };
const said = (re) => assert.match(texts().join('\n'), re);
const notSaid = (re) => assert.doesNotMatch(texts().join('\n'), re);
const on = (u, reply_markup, extra = {}) => ({ message_id: 900, chat: privateChat(u), date: 0, ...(reply_markup ? { reply_markup } : {}), ...extra });
const edits = () => calls('editMessageText');

await run('home: /start shows the keyboard, no id calls', async () => {
  await say(ANN, '/start');
  said(/Hi Ann/);
  assert.match(JSON.stringify(lastSend().reply_markup), /My account[\s\S]*Notifications[\s\S]*Devices/);
  assert.equal(idCalls.length, 0);
  await say(ANN, 'hello there');
  said(/Hi Ann/);
});

await run('groups are ignored', async () => {
  await say(ANN, '/start', { chat: { id: -100, type: 'supergroup', title: 'g' } });
  assert.equal(state.calls.filter((c) => c.method === 'sendMessage').length, 0);
});

await run('login: match code shown, approve and deny go to id', async () => {
  route('start', (b) => ({ ok: true, kind: 'login', host: 'chth.cafe', code: 'K7M', device: 'Chrome on Windows', verified: true, cafe: 'Laleh <Roastery>' }));
  route('approve', (b) => ({ ok: true, host: 'chth.cafe' }));
  await say(ANN, '/start login_abc123XYZ');
  const card = calls('sendMessage').at(-1);
  assert.match(card.text, /Sign in to chth\.cafe\?/);
  assert.match(card.text, /<code>K7M<\/code>/);
  assert.match(card.text, /Verified café · Laleh &lt;Roastery&gt;/);
  assert.match(card.text, /turns on no notifications/);
  assert.deepEqual(buttonsOf(card).map((b) => b.callback_data), ['ap:login:y:abc123XYZ', 'ap:login:n:abc123XYZ']);
  const start = calledId('start')[0].body;
  assert.deepEqual(start, { kind: 'login', token: 'abc123XYZ', user: { id: 11, username: 'ann', first_name: 'Ann', language_code: 'en' } });
  assert.equal(calledId('prefs').length + calledId('pref.set').length + calledId('optin').length, 0, 'opening a login never touches notifications');

  await press(ANN, 'ap:login:y:abc123XYZ', on(ANN));
  assert.deepEqual(calledId('approve')[0].body, { kind: 'login', token: 'abc123XYZ', approve: true, user: start.user });
  assert.match(edits().at(-1).text, /Approved\. You're signed in to chth\.cafe/);
  assert.equal(edits().at(-1).reply_markup, undefined, 'the buttons are gone');

  await press(ANN, 'ap:login:n:abc123XYZ', on(ANN));
  assert.equal(calledId('approve')[1].body.approve, false);
  assert.match(edits().at(-1).text, /Denied/);
  const c = await counterValues();
  assert.equal(c.approved, 1);
  assert.equal(c.denied, 1);
});

await run('login: id errors become plain answers', async () => {
  route('start', () => ({ ok: false, error: 'expired' }));
  await say(ANN, '/start login_oldoldold');
  said(/expired/);
  resetId();
  route('start', () => ({ __status: 404, __body: { error: 'not_found' } }));
  await say(ANN, '/start login_nothere1');
  said(/isn't valid/);
  resetId();
  route('start', () => ({ ok: true, kind: 'link', account: 'x', identities: [] }));
  await say(ANN, '/start login_wrongkind');
  said(/isn't valid/);
  resetId();
  await say(ANN, '/start login_idisdown');
  said(/CHTH ID isn't reachable/);
  resetId();
  route('approve', () => ({ ok: false, error: 'consumed' }));
  const toast = await press(ANN, 'ap:login:y:abc123XYZ', on(ANN));
  assert.match(toast, /already used/);
  resetId();
  route('approve', () => ({ __status: 429, __body: { error: 'rate_limited' } }));
  assert.match(await press(ANN, 'ap:login:y:abc123XYZ', on(ANN)), /Too many attempts/);
  assert.equal(edits().length, 0, 'a rate limit keeps the buttons so the person can retry');
});

await run('malformed deep links and callbacks never reach id', async () => {
  await say(ANN, '/start login_ab');
  await say(ANN, '/start nope_abcdefgh');
  await say(ANN, `/start login_${'a'.repeat(60)}`);
  await press(ANN, 'ap:login:y:');
  await press(ANN, 'ap:evil:y:abc123XYZ');
  await press(ANN, 'ap:login:y:abc 123');
  await press(ANN, 'ot:11:short');
  await press(ANN, 'os:2x:abc123XYZ');
  await press(ANN, 'or:x:abc123XYZ');
  await press(ANN, 'mute:Bad Scope');
  await press(ANN, 'nt:gym:2');
  await press(ANN, 'rv:no spaces!');
  await press(ANN, 'whatever');
  assert.equal(idCalls.length, 0);
});

await run('link and merge: confirm shows both sides, nothing happens before the tap', async () => {
  route('start', (b) => (b.kind === 'link'
    ? { ok: true, kind: 'link', account: 'Aria', identities: ['Google · a***@gmail.com'] }
    : { ok: true, kind: 'merge', into: 'Aria', from: 'ann', sites: 'Gym, Shop, Café' }));
  route('approve', (b) => (b.kind === 'link' ? { ok: true, account: 'Aria' } : { ok: true, into: 'Aria' }));
  await say(ANN, '/start link_tok123456');
  const link = calls('sendMessage').at(-1);
  assert.match(link.text, /Link this Telegram to your CHTH account\?[\s\S]*Aria[\s\S]*a\*\*\*@gmail\.com[\s\S]*doesn't turn on any notifications/);
  assert.equal(calledId('approve').length, 0);
  await press(ANN, 'ap:link:y:tok123456', on(ANN));
  assert.match(edits().at(-1).text, /Telegram is linked to Aria/);
  await say(ANN, '/start merge_tok654321');
  assert.match(calls('sendMessage').at(-1).text, /Combine two CHTH accounts[\s\S]*Gym, Shop, Café[\s\S]*can't be undone/);
  await press(ANN, 'ap:merge:y:tok654321', on(ANN));
  assert.match(edits().at(-1).text, /combined into Aria/);
  await press(ANN, 'ap:link:n:tok123456', on(ANN));
  assert.match(edits().at(-1).text, /Nothing was linked/);
  const c = await counterValues();
  assert.equal(c.linked, 1);
  assert.equal(c.merged, 1);
});

await run('café opt-in: both boxes start off, toggling is local, Save sends the choice', async () => {
  route('start', () => ({ ok: true, kind: 'optin', cafe: 'Laleh', tx: 0, promo: 0 }));
  route('optin', (b) => ({ ok: true, cafe: 'Laleh', tx: b.tx ? 1 : 0, promo: b.promo ? 1 : 0 }));
  await say(ANN, '/start optin_cafe0001');
  const card = calls('sendMessage').at(-1);
  assert.match(card.text, /Updates from Laleh/);
  assert.deepEqual(buttonsOf(card).map((b) => [...b.text][0]), ['☐', '☐', '💾']);
  assert.deepEqual(buttonsOf(card).map((b) => b.callback_data), ['ot:10:cafe0001', 'ot:01:cafe0001', 'os:00:cafe0001']);
  assert.equal(calledId('optin').length, 0, 'nothing is sent to id until Save');

  await press(ANN, 'ot:10:cafe0001', on(ANN));
  const toggled = calls('editMessageReplyMarkup').at(-1).reply_markup.inline_keyboard.flat();
  assert.deepEqual(toggled.map((b) => [...b.text][0]), ['☑', '☐', '💾']);
  assert.deepEqual(toggled.map((b) => b.callback_data), ['ot:00:cafe0001', 'ot:11:cafe0001', 'os:10:cafe0001']);
  assert.equal(calledId('optin').length, 0);

  await press(ANN, 'os:10:cafe0001', on(ANN));
  assert.deepEqual(calledId('optin')[0].body, { token: 'cafe0001', user: calledId('start')[0].body.user, tx: true, promo: false });
  assert.match(edits().at(-1).text, /Saved for Laleh: order status on/);
  notSaid(/offers on/);

  await press(ANN, 'os:00:cafe0001', on(ANN));
  assert.deepEqual([calledId('optin')[1].body.tx, calledId('optin')[1].body.promo], [false, false]);
  assert.match(edits().at(-1).text, /nothing is on, so no messages will be sent/);
});

await run('café opt-in: id may report earlier choices, they are shown as they are', async () => {
  route('start', () => ({ ok: true, kind: 'optin', cafe: 'Laleh', tx: 1, promo: 0 }));
  await say(ANN, '/start optin_cafe0002');
  assert.deepEqual(buttonsOf(calls('sendMessage').at(-1)).map((b) => [...b.text][0]), ['☑', '☐', '💾']);
});

await run('guest order: tracking this order is the only thing turned on; offers need a second tap', async () => {
  route('start', () => ({ ok: true, kind: 'ord', cafe: 'Laleh', number: '17' }));
  route('ord', (b) => ({ ok: true, cafe: 'Laleh', action: b.action }));
  await say(BOB, '/start ord_guest0001');
  const card = calls('sendMessage').at(-1);
  assert.match(card.text, /سفارش 17|Tracking order 17/);
  assert.deepEqual(buttonsOf(card).map((b) => b.callback_data), ['or:s:guest0001', 'or:o:guest0001']);
  assert.equal(calledId('ord').length, 0, 'offers are not touched by opening the link');
  await press(BOB, 'or:o:guest0001', on(BOB));
  assert.equal(calledId('ord')[0].body.action, 'offers');
  assert.match(edits().at(-1).text, /Offers from Laleh are on|پیشنهادهای Laleh روشن شد/);
  await press(BOB, 'or:s:guest0001', on(BOB));
  assert.equal(calledId('ord')[1].body.action, 'stop');
  assert.match(edits().at(-1).text, /Updates for this order are off|اعلان این سفارش خاموش شد/);
});

await run('notifications: not linked means nothing can be turned on', async () => {
  route('prefs', () => ({ ok: true, linked: false, items: [] }));
  await say(ANN, '/notifications');
  said(/isn't linked to a CHTH account yet[\s\S]*never turns notifications on/);
  assert.deepEqual(buttonsOf(lastSend()).map((b) => b.url), ['https://id.chth.wtf']);
  route('pref.set', () => ({ ok: false, error: 'not_linked' }));
  assert.match(await press(ANN, 'nt:shop_buyer:1', on(ANN)), /isn't linked/);
  assert.match(await press(ANN, 'unmute:shop_buyer', on(ANN)), /isn't linked/);
});

await run('notifications: linked list, toggle one, mute everything', async () => {
  let items = [
    { scope: 'shop_buyer', on: 0 }, { scope: 'gym', on: 1 }, { scope: 'security', on: 1 },
    { scope: 'cafetx_laleh', on: 0, name: 'Laleh' }, { scope: 'cafepromo_laleh', on: 0, name: 'Laleh' }, { scope: 'not a scope', on: 1 },
  ];
  route('prefs', () => ({ ok: true, linked: true, items }));
  route('pref.set', (b) => { items = items.map((i) => (i.scope === b.scope ? { ...i, on: b.on ? 1 : 0 } : i)); return { ok: true, scope: b.scope, on: b.on ? 1 : 0, name: 'Laleh' }; });
  route('mute_all', () => { items = items.map((i) => ({ ...i, on: 0 })); return { ok: true, n: 2 }; });
  await say(ANN, '/notifications');
  const card = lastSend();
  assert.match(card.text, /Everything starts off/);
  assert.deepEqual(buttonsOf(card).map((b) => b.text), [
    '🛍 Shop orders · off', '🏋️ Gym reminders · on', '🛡 Security alerts · on', '☕ Laleh: order status · off', '🎁 Laleh: offers · off', '🔕 Mute everything',
  ]);
  assert.deepEqual(buttonsOf(card).map((b) => b.callback_data), ['nt:shop_buyer:1', 'nt:gym:0', 'nt:security:0', 'nt:cafetx_laleh:1', 'nt:cafepromo_laleh:1', 'nm']);

  const toast = await press(ANN, 'nt:cafepromo_laleh:1', on(ANN));
  assert.match(toast, /On: 🎁 Laleh: offers/);
  assert.deepEqual(calledId('pref.set')[0].body.on, true);
  assert.match(buttonsOf(edits().at(-1)).find((b) => /offers/.test(b.text)).text, /on$/);

  assert.match(await press(ANN, 'nt:gym:0', on(ANN)), /Muted: 🏋️ Gym reminders/);
  assert.equal(calledId('pref.set')[1].body.on, false);

  assert.match(await press(ANN, 'nm', on(ANN)), /Everything is muted/);
  assert.equal(calledId('mute_all').length, 1);
  assert.ok(!buttonsOf(edits().at(-1)).some((b) => b.callback_data === 'nm'), 'no mute-all button when everything is already off');
});

await run('notifications: empty list and id down', async () => {
  route('prefs', () => ({ ok: true, linked: true, items: [] }));
  await say(ANN, '/notifications');
  said(/nothing to turn on yet/);
  resetId();
  await say(ANN, '🔔 Notifications');
  said(/CHTH ID isn't reachable/);
});

await run('mute under a notification: one tap, Undo restores it', async () => {
  route('pref.set', (b) => ({ ok: true, scope: b.scope, on: b.on ? 1 : 0, name: 'Laleh' }));
  const rows = [[{ text: '📦 View order', url: 'https://roastery.ir/o/17' }], [{ text: '🔕 Mute Laleh order alerts', callback_data: 'mute:cafetx_laleh' }]];
  const toast = await press(ANN, 'mute:cafetx_laleh', on(ANN, { inline_keyboard: rows }));
  assert.match(toast, /Muted: ☕ Laleh: order status/);
  assert.deepEqual(calledId('pref.set')[0].body, { user: calledId('pref.set')[0].body.user, scope: 'cafetx_laleh', on: false });
  const muted = calls('editMessageReplyMarkup').at(-1).reply_markup.inline_keyboard;
  assert.deepEqual(muted.flat().map((b) => b.callback_data ?? b.url), ['https://roastery.ir/o/17', 'unmute:cafetx_laleh', 'notif']);

  const back = await press(ANN, 'unmute:cafetx_laleh', on(ANN, { inline_keyboard: muted }));
  assert.match(back, /On again/);
  assert.equal(calledId('pref.set')[1].body.on, true);
  const restored = calls('editMessageReplyMarkup').at(-1).reply_markup.inline_keyboard;
  assert.deepEqual(restored.flat().map((b) => b.callback_data ?? b.url), ['https://roastery.ir/o/17', 'mute:cafetx_laleh']);
  assert.match(restored.at(-1)[0].text, /Mute Laleh order alerts/);

  // the message is gone (inaccessible): the mute still counts
  await press(ANN, 'mute:gym', { message_id: 1, chat: privateChat(ANN) });
  assert.equal(calledId('pref.set').length, 3);

  route('prefs', () => ({ ok: true, linked: true, items: [{ scope: 'gym', on: 0 }] }));
  await press(ANN, 'notif', on(ANN));
  assert.equal(calledId('prefs').length, 1, '⚙️ opens the notifications screen');
  const c = await counterValues();
  assert.ok(c.muted >= 2);
});

await run('notification message: the security row signs a device out', async () => {
  route('revoke', (b) => ({ ok: true }));
  route('sessions', () => ({ ok: true, linked: true, sessions: [] }));
  await press(ANN, 'rv:sess_abc123', on(ANN));
  assert.equal(calledId('revoke')[0].body.session, 'sess_abc123');
  assert.match(await press(ANN, 'ok', on(ANN)), /^$/);
});

await run('devices: list, sign one out, sign out everywhere with a confirmation', async () => {
  let sessions = [{ id: 'sess_a1', label: 'Chrome on Windows · chth.cafe', current: true }, { id: 'sess_b2', label: 'Safari on iPhone <3>' }];
  route('sessions', () => ({ ok: true, linked: true, sessions }));
  route('revoke', (b) => { const had = sessions.some((s) => s.id === b.session); sessions = sessions.filter((s) => s.id !== b.session); return had ? { ok: true } : { __status: 404, __body: { error: 'not_found' } }; });
  route('revoke_all', () => { const n = sessions.length; sessions = []; return { ok: true, n }; });
  await say(ANN, '📱 Devices');
  const card = lastSend();
  assert.match(card.text, /Browsers signed in to CHTH[\s\S]*• Chrome on Windows · chth\.cafe ✅\n• Safari on iPhone &lt;3&gt;/);
  assert.deepEqual(buttonsOf(card).map((b) => b.callback_data), ['rv:sess_a1', 'rv:sess_b2', 'rva']);

  assert.match(await press(ANN, 'rv:sess_b2', on(ANN)), /Signed out/);
  assert.equal(buttonsOf(edits().at(-1)).filter((b) => b.callback_data.startsWith('rv:')).length, 1);
  assert.match(await press(ANN, 'rv:sess_b2', on(ANN)), /already signed out/);

  await press(ANN, 'rva', on(ANN));
  assert.match(edits().at(-1).text, /Sign out of every browser and site\?/);
  assert.deepEqual(buttonsOf(edits().at(-1)).map((b) => b.callback_data), ['rvy', 'dv']);
  assert.equal(calledId('revoke_all').length, 0, 'asking does not sign anyone out');
  await press(ANN, 'dv', on(ANN));
  assert.match(edits().at(-1).text, /Browsers signed in/);

  await press(ANN, 'rvy', on(ANN));
  assert.equal(calledId('revoke_all').length, 1);
  assert.match(edits().at(-1).text, /Signed out everywhere \(1\)/);
  await say(ANN, '/devices');
  said(/No browsers are signed in/);
  const c = await counterValues();
  assert.equal(c.revoked, 3, 'one from the security row, one device, one sign-out-everywhere');
});

await run('devices: not linked', async () => {
  route('sessions', () => ({ ok: true, linked: false }));
  await say(ANN, '/devices');
  said(/isn't linked to a CHTH account yet/);
});

await run('account: widget card for a linked account, plain card when not', async () => {
  route('account', () => ({ ok: true, linked: true, name: 'Aria <A>', plan: 'pro', google: 'a***@gmail.com', telegram: '@ann', phone: false }));
  await say(ANN, '🔑 My account');
  const w = calls('sendWidget').at(-1);
  const data = JSON.parse(w.chat_data);
  assert.equal(data.n, 'Aria <A>');
  assert.equal(data.b, 'PRO');
  assert.deepEqual(data.a.map((r) => r[0]), ['Plan', 'Google', 'Telegram', 'Phone']);
  assert.ok(w.chat_data.length <= 1024);
  assert.deepEqual(Object.keys(data).sort(), ['a', 'b', 'n', 'r'], 'only what the card shows is in the widget');
  const kb = w.reply_markup.inline_keyboard.flat();
  assert.deepEqual(kb.map((b) => b.url ?? b.web_app?.url ?? b.callback_data), ['https://id.chth.wtf', 'https://chth.shop', 'ph']);

  state.fail.sendWidget = 'method not found';
  await say(ANN, '/account');
  assert.match(lastText(), /<b>Aria &lt;A&gt;<\/b>\n\nPlan: CHTH Pro\nGoogle: a\*\*\*@gmail\.com\nTelegram: @ann\nPhone: not shared/);
  delete state.fail.sendWidget;

  resetId();
  route('account', () => ({ ok: true, linked: false }));
  await say(BOB, '/account');
  said(/ساخته|account yet/);
  assert.equal(calls('sendWidget').length, 0);
});

await run('phone: only your own contact, passed to id, removable', async () => {
  route('phone', (b) => ({ ok: true }));
  route('account', () => ({ ok: true, linked: true, name: 'Aria', plan: 'free', phone: true }));
  await press(ANN, 'ph', on(ANN));
  const ask = lastSend();
  assert.equal(ask.reply_markup.keyboard[0][0].request_contact, true);
  assert.match(ask.text, /I don't keep it/);

  await say(ANN, undefined, { contact: { phone_number: '+98 912 123 4567', first_name: 'Someone', user_id: 999 } });
  assert.equal(calledId('phone').length, 0, 'someone else\'s contact is refused');
  said(/isn't your own number/);

  await say(ANN, undefined, { contact: { phone_number: '+98 912 123 4567', first_name: 'Ann', user_id: ANN.id } });
  assert.deepEqual(calledId('phone')[0].body, { user: calledId('phone')[0].body.user, action: 'set', phone: '+989121234567' });
  said(/Phone saved/);
  assert.match(JSON.stringify(lastSend().reply_markup), /My account/, 'the main keyboard is back');

  await say(ANN, undefined, { contact: { phone_number: 'abc', first_name: 'Ann', user_id: ANN.id } });
  assert.equal(calledId('phone').length, 1);

  await press(ANN, 'phx', on(ANN));
  assert.equal(calledId('phone')[1].body.action, 'clear');
  assert.equal(calledId('phone')[1].body.phone, undefined);

  await say(ANN, '✖️ Cancel');
  assert.match(JSON.stringify(lastSend().reply_markup), /My account/);
  const c = await counterValues();
  assert.equal(c.phones, 1);

  resetId();
  route('phone', () => ({ ok: false, error: 'not_linked' }));
  await say(ANN, undefined, { contact: { phone_number: '+989121234567', first_name: 'Ann', user_id: ANN.id } });
  said(/isn't linked to a CHTH account/);
});

await run('language: switching changes the keyboard and later screens', async () => {
  await press(BOB, 'lang:ar', on(BOB));
  assert.match(JSON.stringify(lastSend().reply_markup), /حسابي/);
  route('sessions', () => ({ ok: true, linked: true, sessions: [] }));
  await say(BOB, '/devices');
  said(/المتصفحات المسجّلة في CHTH/);
  await press(BOB, 'lang:en', on(BOB));
  assert.match(JSON.stringify(lastSend().reply_markup), /My account/);
});

await run('about: source, tip and more-from-CHTH buttons', async () => {
  await say(ANN, 'ℹ️ About');
  said(/Signing in never turns notifications on/);
  assert.ok(findButton(lastSend(), /Source code/));
  assert.ok(findButton(lastSend(), /^tip$/));
  await press(ANN, 'tip:more', on(ANN, lastSend().reply_markup, { from: { username: 'chththcbot' } }));
  assert.ok(calls('editMessageReplyMarkup').length);
});

await run('blocking the bot is passed to id and remembered', async () => {
  route('reach', () => ({ ok: true }));
  await blocked(ANN, 'kicked');
  assert.deepEqual(calledId('reach')[0].body, { user: { id: ANN.id }, blocked: true });
  await blocked(ANN, 'member');
  assert.equal(calledId('reach')[1].body.blocked, false);
  await blocked({ id: 5, first_name: 'x' }, 'administrator');
  assert.equal(calledId('reach').length, 2, 'only block and unblock count');
});

await run('callbacks never leak an exception', async () => {
  route('prefs', () => { throw new Error('boom'); });
  await press(ANN, 'notif', on(ANN));
  said(/CHTH ID isn't reachable/);
  state.fail.editMessageText = 'message to edit not found';
  await press(ANN, 'nm', on(ANN));
  delete state.fail.editMessageText;
});

console.log('ok: flow');
