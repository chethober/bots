// Shared helpers for the flow tests: fake users and chats, updates in, what the bot sent out.
import { state } from './sdk-fake.mjs';
import message from '../tgcloud/handlers/message.js';
import callback from '../tgcloud/handlers/callback_query.js';
import edited from '../tgcloud/handlers/edited_message.js';
import chatMember from '../tgcloud/handlers/my_chat_member.js';

export const user = (id, name, extra = {}) => ({ id, is_bot: false, first_name: name, username: name.toLowerCase(), language_code: 'en', ...extra });
export const OWNER = user(10, 'Owner');
export const ANN = user(11, 'Ann');
export const BOB = user(12, 'Bob');
export const CAT = user(13, 'Cat');
export const GROUP = { id: -100700, type: 'supergroup', title: 'Friends' };
export const FORUM = { id: -100701, type: 'supergroup', title: 'Forum', is_forum: true };

let nextId = 1;
let clock = 0;
const realNow = Date.now.bind(Date);
Date.now = () => realNow() + clock * 1000;
export const advance = (sec) => { clock += sec; };

export const setRole = (id, status, extra = {}) => { state.members = { ...(state.members ?? {}), [id]: { status, ...extra } }; };
export const spoken = [];
export const resetCalls = () => { spoken.push(...texts()); state.calls.length = 0; };
export const calls = (method) => state.calls.filter((c) => c.method === method).map((c) => c.params);
export const texts = () => state.calls.filter((c) => /^send|^edit/.test(c.method) && c.params.text).map((c) => c.params.text);
export const lastText = () => texts().at(-1) ?? '';
export const sentTo = (chatId) => state.calls.filter((c) => c.method === 'sendMessage' && c.params.chat_id === chatId).map((c) => c.params.text);

export function msg(chat, from, text, extra = {}) {
  return { message_id: nextId++, date: Math.floor(Date.now() / 1000), chat, from, text, ...extra };
}
export async function say(chat, from, text, extra = {}) {
  resetCalls();
  const m = msg(chat, from, text, extra);
  await message(m);
  return m;
}
export async function reply(chat, from, text, to, extra = {}) {
  return say(chat, from, text, { reply_to_message: to, ...extra });
}
export async function send(m) { resetCalls(); await message(m); return m; }
export async function editMsg(m, text) { resetCalls(); await edited({ ...m, text, edit_date: Math.floor(Date.now() / 1000) }); }
let cbId = 1;
export async function press(chat, from, data, on) {
  resetCalls();
  await callback({ id: `cb${cbId++}`, from, data, message: on ?? { message_id: 1, chat, date: 0 } });
  const answer = calls('answerCallbackQuery').at(-1);
  return answer?.text ?? '';
}
export async function joined(chat, ...users) {
  return send(msg(chat, users[0], undefined, { new_chat_members: users }));
}
export async function botAdded(chat, by) {
  resetCalls();
  await chatMember({ chat, from: by, date: 0, old_chat_member: { status: 'left' }, new_chat_member: { status: 'administrator', user: { id: 1 } } });
}
export const buttonsOf = (params) => (params?.reply_markup?.inline_keyboard ?? []).flat();
export const findButton = (params, re) => buttonsOf(params).find((b) => re.test(b.text) || re.test(b.callback_data ?? ''));
export const lastSend = (method = 'sendMessage') => calls(method).at(-1);
