// End-to-end flows against the in-memory SDK: every module through the real handlers.
import assert from 'node:assert/strict';
import { state } from './sdk-fake.mjs';
import {
  ANN, BOB, CAT, FORUM, GROUP, OWNER, advance, botAdded, buttonsOf, calls, joined, lastSend, msg, press, reply, say, send, setRole, spoken, texts, user,
} from './harness.mjs';
import tick from '../tgcloud/endpoints/tick.js';
import { STRINGS } from '../tgcloud/lib/strings.js';
import { BotApiError } from 'sdk';

const run = async (name, fn) => { await fn(); console.log(`  ok ${name}`); };
const said = (re) => assert.match(texts().join('\n'), re);
const URL_ENTITY = [{ type: 'url', offset: 4, length: 20 }];
const PRIVATE = (u) => ({ id: u.id, type: 'private' });

setRole(OWNER.id, 'creator');
for (const u of [ANN, BOB, CAT]) setRole(u.id, 'member');
await botAdded(GROUP, OWNER);

await run('bot added: greets and creates the settings', async () => {
  said(/companion of this group/);
});

// --- expenses ---------------------------------------------------------------------------
await run('expenses: join, add, balance, settle, undo, restore, custom shares', async () => {
  await say(GROUP, ANN, '/join'); await say(GROUP, BOB, '/join');
  await say(GROUP, ANN, '/add 60 Dinner');
  assert.match(lastSend().text, /New expense/);
  await press(GROUP, ANN, 'd:1:e');
  said(/#1<\/b> Dinner/);
  await say(GROUP, BOB, '/balance');
  said(/Bob → Ann: 30\.00/);
  await say(GROUP, BOB, '/settle @ann');
  said(/Bob paid Ann 30\.00/);
  await say(GROUP, BOB, '/undo');
  said(/#2<\/b> undone/);
  await press(GROUP, BOB, 'r:2');
  assert.ok(calls('editMessageText').length || calls('sendMessage').length, 'restore answers');
  await say(GROUP, ANN, '/add 90 Taxi @bob=30 @ann=60');
  said(/Ann 60\.00 · Bob 30\.00/);
  await say(GROUP, ANN, '/add 90 Taxi @bob=30 @ann=30');
  assert.ok(!/#\d+<\/b> Taxi/.test(texts().join('\n')), 'amounts that do not add up must be refused');
  await say(GROUP, ANN, '/add abc');
  assert.ok(texts().length, 'bad amount is answered');
  await say(GROUP, ANN, '/history');
  said(/recent expenses/);
});

// --- polls ------------------------------------------------------------------------------
await run('polls: native poll, yes/no, close', async () => {
  await say(GROUP, BOB, '/poll Pizza? | Yes | No');
  const poll = calls('sendPoll').at(-1);
  assert.equal(poll.question, 'Pizza?');
  assert.deepEqual(poll.options.map((o) => o.text), ['Yes', 'No']);
  await say(GROUP, BOB, '/poll Movie tonight?');
  assert.equal(calls('sendPoll').at(-1).options.length, 3);
  const pollMsg = { message_id: state.msgId, chat: GROUP, poll: { question: 'Movie tonight?' } };
  await say(GROUP, BOB, '/poll');
  said(/\/poll/);
  await reply(GROUP, ANN, '/closepoll', pollMsg);
  said(/Only whoever started the poll/);
  await reply(GROUP, BOB, '/closepoll', pollMsg);
  said(/Yes · 2/);
});

// --- events -----------------------------------------------------------------------------
await run('events: RSVP buttons, list, close', async () => {
  await say(GROUP, OWNER, '/event Pizza night | Friday 8pm');
  const card = lastSend();
  assert.match(card.text, /Pizza night/);
  const on = { message_id: 500, chat: GROUP };
  const [inBtn, , maybeBtn] = buttonsOf(card);
  await press(GROUP, ANN, inBtn.callback_data, on);
  assert.match(calls('editMessageText').at(-1).text, /In \(1\): Ann/);
  await press(GROUP, BOB, inBtn.callback_data, on);
  await press(GROUP, BOB, maybeBtn.callback_data, on);
  assert.match(calls('editMessageText').at(-1).text, /In \(1\): Ann[\s\S]*Maybe \(1\): Bob/);
  await say(GROUP, ANN, '/events');
  said(/Pizza night/);
  await press(GROUP, ANN, 'e:1:x', on);
  assert.ok(!calls('editMessageText').length, 'only the owner or an admin can close an event');
  await press(GROUP, OWNER, 'e:1:x', on);
  assert.ok(calls('editMessageText').length);
});

// --- reminders and birthdays ------------------------------------------------------------
await run('reminders: set, list, cancel, fire; birthdays', async () => {
  await say(GROUP, ANN, '/timezone +3:30');
  said(/Only group admins/);
  await say(GROUP, OWNER, '/timezone +3:30');
  said(/UTC\+3:30/);
  await say(GROUP, ANN, '/remind 10m call mom');
  said(/remind you/);
  await say(GROUP, ANN, '/remind 10m cancel me');
  const cancel = lastSend().reply_markup.inline_keyboard[0][0].callback_data;
  await press(GROUP, ANN, cancel);
  await say(GROUP, ANN, '/reminders');
  said(/call mom/);
  assert.ok(!/cancel me/.test(texts().join('\n')));
  await say(GROUP, ANN, '/remind');
  said(/\/remind/);
  advance(700);
  await say(GROUP, BOB, 'anyone here?');
  said(/Reminder<\/b>: call mom/);
  await say(GROUP, ANN, '/birthday Bob 03-21');
  said(/happy birthday every year on 03-21/);
  await say(GROUP, ANN, '/birthdays');
  said(/03-21 · Bob/);
});

// --- lists and notes --------------------------------------------------------------------
await run('lists and notes', async () => {
  await say(GROUP, ANN, '/list Groceries milk, eggs');
  assert.match(lastSend().text, /Groceries[\s\S]*milk[\s\S]*eggs/);
  const on = { message_id: 600, chat: GROUP };
  await press(GROUP, BOB, 'l:1:t:1', on);
  assert.match(calls('editMessageText').at(-1).text, /☑[\s\S]*milk/);
  await say(GROUP, ANN, '/lists');
  said(/Groceries.*1\/2/);
  await say(GROUP, ANN, '/rmitem groceries 2');
  assert.ok(!/eggs/.test(lastSend().text));
  await say(GROUP, ANN, '/note wifi The password is abc123');
  said(/saved/);
  await say(GROUP, BOB, '/note wifi');
  said(/abc123/);
  await say(GROUP, BOB, '/note wifi overwritten');
  said(/./);
  await say(GROUP, BOB, '/note wifi');
  assert.match(texts().join('\n'), /abc123/, 'only the author or an admin can change a note');
  await say(GROUP, ANN, '/notes');
  said(/wifi/);
  await say(GROUP, ANN, '/delnote wifi');
  await say(GROUP, ANN, '/dellist groceries');
  said(/deleted/i);
});

// --- welcome, rules, join gate ----------------------------------------------------------
await run('welcome and rules', async () => {
  await say(GROUP, OWNER, '/setwelcome Hi {name}! Please read the /rules');
  await say(GROUP, OWNER, '/setrules 1. Be kind');
  await say(GROUP, ANN, '/setrules hacked');
  said(/admin/i);
  await say(GROUP, BOB, '/rules');
  said(/1\. Be kind/);
  await say(GROUP, OWNER, '/welcome on');
  await joined(GROUP, CAT);
  assert.match(calls('sendMessage').at(-1).text, /Hi .*Cat.*/);
  assert.ok(buttonsOf(calls('sendMessage').at(-1)).length, 'a Rules button');
  await say(GROUP, OWNER, '/welcome off');
});

await run('join gate: button, captcha, wrong answer, timeout', async () => {
  const NEW = user(30, 'Newbie'); setRole(30, 'member');
  await say(GROUP, OWNER, '/gate button');
  await joined(GROUP, NEW);
  assert.equal(calls('restrictChatMember').at(-1).permissions.can_send_messages, false);
  const prompt = calls('sendMessage').at(-1);
  const ok = buttonsOf(prompt)[0].callback_data;
  assert.equal(ok, 'g:30:ok');
  assert.match(await press(GROUP, ANN, ok), /for the newcomer/);
  assert.equal(calls('restrictChatMember').length, 0);
  await press(GROUP, NEW, ok);
  const lifted = calls('restrictChatMember').at(-1);
  assert.equal(lifted.permissions.can_send_messages, true);
  assert.equal(lifted.permissions.can_pin_messages, false, 'unmuting must never hand out admin powers');
  assert.equal(lifted.permissions.can_change_info, false);
  assert.equal(calls('deleteMessage').length, 1, 'the prompt is removed once passed');

  const NEW2 = user(31, 'Second'); setRole(31, 'member');
  await say(GROUP, OWNER, '/gate captcha');
  await joined(GROUP, NEW2);
  const answers = buttonsOf(calls('sendMessage').at(-1)).map((b) => b.callback_data);
  const [, uid] = answers[0].split(':');
  assert.equal(uid, '31');
  const sum = /(\d+) \+ (\d+)/.exec(calls('sendMessage').at(-1).text);
  const right = `g:31:${Number(sum[1]) + Number(sum[2])}`;
  assert.ok(answers.includes(right));
  const wrong = answers.find((a) => a !== right);
  await press(GROUP, NEW2, wrong);
  assert.equal(calls('restrictChatMember').length, 0, 'a wrong answer changes nothing');
  await press(GROUP, NEW2, right);
  assert.equal(calls('restrictChatMember').at(-1).permissions.can_send_messages, true);

  const LATE = user(32, 'Late'); setRole(32, 'member');
  await joined(GROUP, LATE);
  advance(310);
  await say(GROUP, ANN, 'still here');
  assert.ok(calls('banChatMember').some((c) => c.user_id === 32), 'someone who never answers is removed');
  assert.ok(calls('unbanChatMember').some((c) => c.user_id === 32), 'and can come back');
  await say(GROUP, OWNER, '/gate off');
});

// --- warn ladder, mute, kick ------------------------------------------------------------
await run('warnings lead to a mute, with history, undo and a ladder', async () => {
  const m = await say(GROUP, BOB, 'something rude');
  await reply(GROUP, ANN, '/warn nope', m);
  said(/admin/i);
  assert.equal(calls('restrictChatMember').length, 0);
  await reply(GROUP, OWNER, '/warn spamming', m);
  said(/was warned \(1\/3\)[\s\S]*spamming/);
  const undo = buttonsOf(lastSend())[0].callback_data;
  assert.match(undo, /^w:u:12$/);
  assert.match(await press(GROUP, ANN, undo), /admin/i);
  await press(GROUP, OWNER, undo);
  await reply(GROUP, OWNER, '/warns', m);
  said(/0\/3/);
  for (const reason of ['one', 'two', 'three']) await reply(GROUP, OWNER, `/warn ${reason}`, m);
  said(/reached 3\/3[\s\S]*24h/);
  const muted = calls('restrictChatMember').at(-1);
  assert.equal(muted.user_id, 12);
  assert.equal(muted.permissions.can_send_messages, false);
  assert.ok(muted.until_date > Date.now() / 1000);
  await reply(GROUP, OWNER, '/warns', m);
  said(/Muted \(warning limit\)[\s\S]*Warning: three/);
  await reply(GROUP, OWNER, '/unmute', m);
  const back = calls('restrictChatMember').at(-1);
  assert.equal(back.permissions.can_send_messages, true);
  assert.equal(back.permissions.can_pin_messages, false);
  for (const reason of ['a', 'b', 'c']) await reply(GROUP, OWNER, `/warn ${reason}`, m);
  const second = calls('restrictChatMember').at(-1);
  assert.ok(second.until_date - Math.floor(Date.now() / 1000) > 24 * 3600 * 6, 'a repeat offender is muted for longer');
  await reply(GROUP, OWNER, '/resetwarns', m);
  await reply(GROUP, OWNER, '/unmute', m);
  const adminTarget = { message_id: 900, chat: GROUP, from: OWNER };
  await reply(GROUP, OWNER, '/warn x', adminTarget);
  assert.equal(calls('restrictChatMember').length, 0, 'admins cannot be warned');
  await reply(GROUP, OWNER, '/warn x', { message_id: 901, chat: GROUP, from: { id: 99, is_bot: true, first_name: 'Bot' } });
  said(/bot/i);
  await say(GROUP, OWNER, '/warnlimit 2');
  said(/2 warnings/);
  await say(GROUP, OWNER, '/warnlimit 50');
  said(/\/warnlimit/);
  await say(GROUP, OWNER, '/mutetime 2h');
  said(/2h/);
  await say(GROUP, OWNER, '/warnlimit 3');
  await say(GROUP, OWNER, '/mutetime 1d');
});

await run('mute, unmute, kick', async () => {
  const m = await say(GROUP, CAT, 'hello');
  await reply(GROUP, OWNER, '/mute 2h being loud', m);
  const mute = calls('restrictChatMember').at(-1);
  assert.equal(mute.user_id, 13);
  assert.ok(Math.abs(mute.until_date - (Math.floor(Date.now() / 1000) + 7200)) < 5);
  await reply(GROUP, OWNER, '/mute @cat 30m', m);
  await reply(GROUP, OWNER, '/kick', m);
  assert.ok(calls('banChatMember').some((c) => c.user_id === 13));
  assert.ok(calls('unbanChatMember').length);
  await say(GROUP, OWNER, '/mute');
  said(/reply|Reply/);
  await say(GROUP, ANN, '/kick');
  assert.equal(calls('banChatMember').length, 0);
});

await run('the bot without admin rights asks for them instead of failing', async () => {
  const m = await say(GROUP, CAT, 'hello again');
  state.fail.restrictChatMember = 'Bad Request: not enough rights to restrict/unrestrict chat member';
  await reply(GROUP, OWNER, '/mute 1h', m);
  said(/admin|rights/i);
  assert.ok(!/went wrong/i.test(texts().join('\n')));
  delete state.fail.restrictChatMember;
});

// --- lock, quiet hours ------------------------------------------------------------------
await run('lock and unlock, timed lock ends by itself', async () => {
  state.chatPermissions = { can_send_messages: true, can_send_photos: true, can_pin_messages: false, can_invite_users: true };
  await say(GROUP, ANN, '/lock');
  assert.equal(calls('setChatPermissions').length, 0, 'only admins lock the chat');
  await say(GROUP, OWNER, '/lock 10m');
  assert.equal(calls('setChatPermissions').at(-1).permissions.can_send_messages, false);
  await say(GROUP, OWNER, '/unlock');
  const restored = calls('setChatPermissions').at(-1).permissions;
  assert.equal(restored.can_send_messages, true);
  assert.equal(restored.can_pin_messages, false, 'the chat gets its own permissions back');
  await say(GROUP, OWNER, '/unlock');
  said(/isn't locked/i);
  await say(GROUP, OWNER, '/lock 10m');
  advance(700);
  await say(GROUP, ANN, 'is it open?');
  assert.equal(calls('setChatPermissions').at(-1).permissions.can_send_messages, true);
  said(/open again/i);
});

await run('quiet hours lock at night and open in the morning (also from the tick)', async () => {
  await say(GROUP, OWNER, '/timezone 0');
  const hour = 3600;
  const dayStart = Math.floor(Date.now() / 1000 / 86400) * 86400;
  advance(dayStart + 20 * hour - Math.floor(Date.now() / 1000));
  await say(GROUP, OWNER, '/quiet 23:00 07:00');
  said(/Quiet hours on/);
  assert.ok(!calls('setChatPermissions').length, 'not locked in the daytime');
  advance(4 * hour);
  assert.deepEqual(await tick({}, {}), { reminders: 0, quietChats: 1 });
  assert.equal(calls('setChatPermissions').at(-1).permissions.can_send_messages, false);
  advance(8 * hour);
  await tick({}, {});
  assert.equal(calls('setChatPermissions').at(-1).permissions.can_send_messages, true);
  await say(GROUP, OWNER, '/quiet off');
  said(/off/i);
  await assert.rejects(() => tick({}, { initData: 'x' }), /Not available/);
});

// --- link, forward, media, flood policy -------------------------------------------------
await run('link, forward and media policy; admins are exempt', async () => {
  const text = 'see https://spam.example/x';
  await say(GROUP, OWNER, '/antilink delete');
  await say(GROUP, ANN, text, { entities: URL_ENTITY });
  assert.equal(calls('deleteMessage').length, 1);
  await say(GROUP, OWNER, text, { entities: URL_ENTITY });
  assert.equal(calls('deleteMessage').length, 0);
  await say(GROUP, OWNER, '/antilink warn');
  await say(GROUP, CAT, text, { entities: URL_ENTITY });
  assert.equal(calls('deleteMessage').length, 1);
  said(/warned/);
  await say(GROUP, OWNER, '/antilink off');
  await say(GROUP, ANN, text, { entities: URL_ENTITY });
  assert.equal(calls('deleteMessage').length, 0);

  await say(GROUP, OWNER, '/antiforward on');
  await say(GROUP, ANN, 'fwd', { forward_origin: { type: 'user' } });
  assert.equal(calls('deleteMessage').length, 1);
  await say(GROUP, ANN, 'auto', { forward_origin: { type: 'channel' }, is_automatic_forward: true });
  assert.equal(calls('deleteMessage').length, 0);
  await say(GROUP, OWNER, '/antiforward off');

  await say(GROUP, OWNER, '/media sticker off');
  await say(GROUP, ANN, undefined, { sticker: { file_id: 's' } });
  assert.equal(calls('deleteMessage').length, 1);
  await say(GROUP, ANN, undefined, { photo: [{ file_id: 'p' }] });
  assert.equal(calls('deleteMessage').length, 0);
  await say(GROUP, OWNER, '/media all off');
  await say(GROUP, ANN, undefined, { photo: [{ file_id: 'p' }] });
  assert.equal(calls('deleteMessage').length, 1);
  await say(GROUP, OWNER, '/media all on');
  await say(GROUP, OWNER, '/media nonsense off');
  said(/\/media/);
});

await run('anti-flood mutes the flooder and spares admins', async () => {
  await say(GROUP, OWNER, '/antiflood 3');
  for (let i = 0; i < 4; i++) await say(GROUP, BOB, `spam ${i}`);
  assert.equal(calls('restrictChatMember').at(-1).user_id, 12);
  assert.ok(calls('deleteMessage').length);
  await send(msg(GROUP, OWNER, 'hello'));
  for (let i = 0; i < 6; i++) await say(GROUP, OWNER, `admin ${i}`);
  assert.equal(calls('restrictChatMember').length, 0);
  await say(GROUP, OWNER, '/antiflood 1');
  said(/\/antiflood/);
  await say(GROUP, OWNER, '/antiflood off');
  await reply(GROUP, OWNER, '/unmute', { message_id: 1, chat: GROUP, from: BOB });
});

// --- reports, log, purge ----------------------------------------------------------------
await run('report queue: member flags, admin reviews', async () => {
  const bad = await say(GROUP, BOB, 'rude message');
  await reply(GROUP, ANN, '/report it is rude', bad);
  const card = calls('sendMessage').find((c) => c.reply_markup);
  const [del, warn, mute, dismiss] = buttonsOf(card).map((b) => b.callback_data);
  assert.deepEqual([del, warn, mute, dismiss], ['rp:1:d', 'rp:1:w', 'rp:1:m', 'rp:1:x']);
  await say(GROUP, ANN, '/reports');
  assert.equal(calls('sendMessage').length, 1, 'members cannot read the queue');
  assert.match(await press(GROUP, ANN, del), /admin/i);
  assert.equal(calls('deleteMessage').length, 0);
  await say(GROUP, OWNER, '/reports');
  said(/Report #1/);
  await press(GROUP, OWNER, warn);
  assert.ok(texts().join('\n').match(/warned/), 'warn from a report');
  assert.match(await press(GROUP, OWNER, dismiss), /./);
  await reply(GROUP, CAT, '/report', { message_id: 77, chat: GROUP, from: CAT });
  assert.ok(texts().length, 'cannot report your own message');
  await say(GROUP, ANN, '/report');
  said(/reply/i);
  const second = await say(GROUP, BOB, 'another');
  await reply(GROUP, ANN, '/report', second);
  await press(GROUP, OWNER, 'rp:2:d');
  assert.ok(calls('deleteMessage').some((c) => c.message_id === second.message_id));
});

await run('admin action log goes to the admin DM or a topic', async () => {
  await say(GROUP, OWNER, '/setlog');
  said(/private chat/i);
  const m = await say(GROUP, CAT, 'hi');
  await reply(GROUP, OWNER, '/mute 1h', m);
  assert.ok(calls('sendMessage').some((c) => c.chat_id === OWNER.id && /Muted/.test(c.text)), 'the log reaches the admin');
  await say(GROUP, OWNER, '/setlog topic', { is_topic_message: true, message_thread_id: 9 });
  await reply(GROUP, OWNER, '/unmute', m);
  assert.ok(calls('sendMessage').some((c) => c.chat_id === GROUP.id && c.message_thread_id === 9));
  await say(GROUP, OWNER, '/setlog off');
  await reply(GROUP, OWNER, '/mute 1h', m);
  assert.ok(!calls('sendMessage').some((c) => c.chat_id === OWNER.id && /Muted/.test(c.text)));
  await say(GROUP, ANN, '/setlog');
  assert.equal(calls('sendMessage').length, 1);
  await reply(GROUP, OWNER, '/unmute', m);
});

await run('purge with confirmation', async () => {
  await say(GROUP, CAT, '/join');
  await say(GROUP, OWNER, '/cleanup on');
  const junk = [];
  for (let i = 0; i < 3; i++) junk.push(await say(GROUP, CAT, `junk ${i}`));
  await say(GROUP, ANN, 'normal');
  await say(GROUP, OWNER, '/purge 2 @cat');
  assert.equal(calls('deleteMessages').length, 0, 'nothing is deleted before the confirm');
  const [confirm, cancel] = buttonsOf(lastSend()).map((b) => b.callback_data);
  assert.match(await press(GROUP, ANN, confirm), /admin/i);
  assert.equal(calls('deleteMessages').length, 0);
  await press(GROUP, OWNER, confirm);
  const gone = calls('deleteMessages').at(-1).message_ids;
  assert.deepEqual([...gone].sort(), [junk[1].message_id, junk[2].message_id].sort());
  await say(GROUP, OWNER, '/purge 2 @cat');
  await press(GROUP, OWNER, cancel);
  assert.equal(calls('deleteMessages').length, 0);
  await reply(GROUP, OWNER, '/purge', junk[0]);
  assert.match(buttonsOf(lastSend())[0].callback_data, /^pg:r:/);
  await say(GROUP, OWNER, '/purge');
  said(/\/purge/);
  await say(GROUP, ANN, '/purge 3 @cat');
  assert.equal(calls('sendMessage').length, 1);
  await say(GROUP, OWNER, '/cleanup off');
});

// --- topics, settings, language ---------------------------------------------------------
await run('topic helpers in a forum, a refusal elsewhere', async () => {
  setRole(OWNER.id, 'creator');
  await botAdded(FORUM, OWNER);
  const inTopic = { is_topic_message: true, message_thread_id: 5 };
  await say(FORUM, OWNER, '/newtopic Plans', inTopic);
  assert.deepEqual(calls('createForumTopic').at(-1), { chat_id: FORUM.id, name: 'Plans' });
  await say(FORUM, OWNER, '/renametopic Plans 2', inTopic);
  assert.equal(calls('editForumTopic').at(-1).name, 'Plans 2');
  await say(FORUM, OWNER, '/closetopic', inTopic);
  assert.equal(calls('closeForumTopic').length, 1);
  await say(FORUM, OWNER, '/reopentopic', inTopic);
  assert.equal(calls('reopenForumTopic').length, 1);
  await say(FORUM, ANN, '/closetopic', inTopic);
  assert.equal(calls('closeForumTopic').length, 0);
  await say(GROUP, OWNER, '/newtopic Plans');
  assert.equal(calls('createForumTopic').length, 0);
});

await run('settings panel is admin-only and edits in place', async () => {
  await say(GROUP, OWNER, '/settings');
  const on = { message_id: 700, chat: GROUP };
  assert.match(lastSend().text, /Group settings/);
  const keys = buttonsOf(lastSend()).map((b) => b.callback_data);
  assert.ok(keys.includes('cfg:gate') && keys.includes('cfg:link') && keys.includes('cfg:quiet'));
  for (const key of keys.filter((k) => k !== 'cfg:lang')) {
    await press(GROUP, OWNER, key, on);
    assert.ok(calls('editMessageText').length, `${key} redraws the panel`);
  }
  assert.match(await press(GROUP, ANN, 'cfg:wel', on), /admin/i);
  assert.equal(calls('editMessageText').length, 0);
  await say(GROUP, OWNER, '/language');
  assert.ok(buttonsOf(lastSend()).length >= 5);
  await press(GROUP, OWNER, 'gl:fa', on);
  await say(GROUP, OWNER, '/help');
  assert.match(lastSend().text, /خرج‌ها/);
  await say(GROUP, OWNER, '/help expenses');
  await press(GROUP, OWNER, 'gl:en', on);
  await say(GROUP, OWNER, '/help');
  assert.match(lastSend().text, /What I can do/);
  await say(GROUP, OWNER, '/about');
  said(/privacy|Privacy|store/i);
});

await run('private chat: start, rules deep link, balances, help', async () => {
  await say(PRIVATE(ANN), ANN, '/start');
  said(/companion of your friends/);
  await say(PRIVATE(ANN), ANN, `/start rules_${GROUP.id}`);
  said(/1\. Be kind/);
  await say(PRIVATE(ANN), ANN, '/balance');
  said(/./);
  await say(PRIVATE(ANN), ANN, '/help');
  said(/What I can do/);
  await say(PRIVATE(ANN), ANN, '/help expenses');
  said(/\/add/);
  await say(PRIVATE(ANN), ANN, '/language');
  said(/./);
  await say(PRIVATE(ANN), ANN, '/start rules_-1');
  said(/./);
});

await run('unknown input and bots are ignored; migration moves the settings', async () => {
  await say(GROUP, ANN, '/nosuchcommand');
  assert.equal(calls('sendMessage').length, 0);
  await say(GROUP, ANN, '/add@otherbot 5');
  assert.equal(calls('sendMessage').length, 0);
  await send(msg(GROUP, { id: 55, is_bot: true, first_name: 'Other' }, '/help'));
  assert.equal(calls('sendMessage').length, 0);
  await send(msg(GROUP, ANN, undefined, { migrate_to_chat_id: -100999 }));
  await say({ ...GROUP, id: -100999 }, ANN, '/join');
  said(/already|joined/i);
});

// --- the output itself ------------------------------------------------------------------
spoken.push(...texts());
const keys = new Set(Object.keys(STRINGS));
for (const text of spoken) {
  assert.ok(!keys.has(text), `a bare string key was sent: ${text}`);
  assert.ok(!/undefined|NaN|\[object|\{[a-z]+\}/.test(text), `bad text: ${text}`);
}
console.log(`ok: flow (${spoken.length} messages checked)`);
