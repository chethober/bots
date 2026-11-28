// Small helpers for talking in a group: who may run admin commands, mentions, replying in the
// right topic.

import { api } from 'sdk';
import { esc } from './util.js';

// Telegram shows an admin who posts anonymously as this user.
const ANON_ADMIN_BOT = 1087968824;

/** True for the chat's creator and administrators (asks Telegram). */
export async function isAdmin(chatId, userId) {
  try {
    const m = await api.getChatMember({ chat_id: chatId, user_id: userId });
    return m.status === 'creator' || m.status === 'administrator';
  } catch {
    return false;
  }
}

/** Whether the sender of a group message is an admin (anonymous admins post as the chat itself). */
export async function senderIsAdmin(message) {
  if (message.sender_chat?.id === message.chat.id || message.from?.id === ANON_ADMIN_BOT) return true;
  return message.from ? isAdmin(message.chat.id, message.from.id) : false;
}

/** The topic a group message belongs to (0 = General or a group without topics). */
export const threadOf = (message) => (message.is_topic_message && message.message_thread_id) || 0;

/** A link that shows a person's name and opens their profile (does not notify them). */
export const mention = (id, name) => `<a href="tg://user?id=${id}">${esc(name)}</a>`;

/** What a Telegram user object is called. */
export const nameOfUser = (u) => [u.first_name, u.last_name].filter(Boolean).join(' ') || (u.username ? `@${u.username}` : String(u.id));

/** The bot's rights in a chat → { admin, canDelete, canRestrict } (all false when it can't tell). */
export async function botRights(chatId, botId) {
  try {
    const m = await api.getChatMember({ chat_id: chatId, user_id: botId });
    if (m.status === 'creator') return { admin: true, canDelete: true, canRestrict: true };
    if (m.status !== 'administrator') return { admin: false, canDelete: false, canRestrict: false };
    return { admin: true, canDelete: m.can_delete_messages !== false, canRestrict: m.can_restrict_members !== false };
  } catch {
    return { admin: false, canDelete: false, canRestrict: false };
  }
}

let me = null;
/** The bot's own user id (asked once per isolate). */
export async function botId() {
  me ??= (await api.getMe()).id;
  return me;
}
