// Shared helpers for the flow tests: a fake person, updates in, what the bot sent out, and a
// scriptable CHTH ID (every call is checked to be signed as chththcbot).
import { state } from './sdk-fake.mjs';
import assert from 'node:assert/strict';
import message from '../tgcloud/handlers/message.js';
import callback from '../tgcloud/handlers/callback_query.js';
import chatMember from '../tgcloud/handlers/my_chat_member.js';

export const user = (id, name, extra = {}) => ({ id, is_bot: false, first_name: name, username: name.toLowerCase(), language_code: 'en', ...extra });
export const ANN = user(11, 'Ann');
export const BOB = user(12, 'Bob', { language_code: 'fa' });
export const privateChat = (u) => ({ id: u.id, type: 'private' });

let nextId = 1;
export const calls = (method) => state.calls.filter((c) => c.method === method).map((c) => c.params);
export const texts = () => state.calls.filter((c) => /^send|^edit/.test(c.method) && c.params.text).map((c) => c.params.text);
export const lastText = () => texts().at(-1) ?? '';
export const reset = () => { state.calls.length = 0; };
export const buttonsOf = (params) => (params?.reply_markup?.inline_keyboard ?? []).flat();
export const findButton = (params, re) => buttonsOf(params).find((b) => re.test(b.text) || re.test(b.callback_data ?? ''));
export const lastSend = (method = 'sendMessage') => calls(method).at(-1);

export async function say(from, text, extra = {}) {
  reset();
  const m = { message_id: nextId++, date: Math.floor(Date.now() / 1000), chat: privateChat(from), from, text, ...extra };
  await message(m);
  return m;
}

let cbId = 1;
/** Taps a button; `on` is the message it sits on (defaults to a bare private message). */
export async function press(from, data, on) {
  reset();
  await callback({ id: `cb${cbId++}`, from, data, message: on ?? { message_id: nextId++, chat: privateChat(from), date: 0 } });
  return calls('answerCallbackQuery').at(-1)?.text ?? '';
}

export const blocked = (from, status) => chatMember({
  chat: privateChat(from), from, date: 0, old_chat_member: { status: status === 'kicked' ? 'member' : 'kicked' }, new_chat_member: { status, user: { id: 1 } },
});

/** Scripts CHTH ID: route('prefs', (body) => ({ ok: true, ... })). Returns the bodies it received. */
export const idCalls = [];
export function route(name, fn) {
  state.routes.push([new RegExp(`/internal/bot/${name.replace('.', '\\.')}$`), async (url, init) => {
    assert.equal(init.headers['X-Chth-Source'], 'chththcbot', 'every call to id is signed as chththcbot');
    assert.match(init.headers['X-Chth-Signature'], /^[0-9a-f]{64}$/);
    const body = JSON.parse(init.body);
    idCalls.push({ name, body });
    return fn(body);
  }]);
}
export const resetId = () => { state.routes.length = 0; idCalls.length = 0; };
export const calledId = (name) => idCalls.filter((c) => c.name === name);
