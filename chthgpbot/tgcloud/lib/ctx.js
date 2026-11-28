// What a group command handler gets: the message, the group's settings and language, and the
// helpers to answer in the same topic. Built once per command by lib/group.js.

import { api } from 'sdk';
import { mention, nameOfUser, senderIsAdmin, threadOf } from './chat.js';
import { getMember } from './ledger.js';
import { t } from './strings.js';
import { db } from 'sdk';
import { and, eq } from 'sdk/db';
import { members } from '../schema.js';

export function makeCtx({ message, pool, cmd, args, text }) {
  const { chat } = message;
  const threadId = threadOf(message);
  let adminCheck = null;
  const ctx = {
    message, chat, chatId: chat.id, threadId, from: message.from, pool, locale: pool.locale, cmd, args, text,
    t: (key, vars) => t(pool.locale, key, vars),
    say: (body, extra = {}) => api.sendMessage({
      chat_id: chat.id, message_thread_id: threadId || undefined, text: body, parse_mode: 'HTML',
      link_preview_options: { is_disabled: true }, ...extra,
    }),
    reply: (body, extra = {}) => ctx.say(body, {
      reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true }, ...extra,
    }),
    isAdmin: () => (adminCheck ??= senderIsAdmin(message)),
    async needAdmin() {
      if (await ctx.isAdmin()) return true;
      await ctx.reply(t(pool.locale, 'err_admin_only'));
      return false;
    },
    /** The sender as { id, name } (an anonymous admin as the group). */
    actor: () => (message.from && message.from.id !== 1087968824
      ? { id: message.from.id, name: nameOfUser(message.from) }
      : { id: message.sender_chat?.id ?? chat.id, name: message.sender_chat?.title ?? chat.title ?? 'admin' }),
  };
  return ctx;
}

/**
 * Who a moderation command is about: the author of the message it replies to, else a text mention
 * or a @username of someone the bot knows. → { user: { id, name, username }, rest } with the
 * arguments left after the mention, or { error: 'reply'|'bot'|'self'|'unknown' }.
 */
export async function targetOf(ctx, { allowSelf = false } = {}) {
  const { message, args } = ctx;
  const replied = message.reply_to_message;
  let user = null;
  let rest = args;
  if (replied && !replied.forum_topic_created && replied.from && replied.from.id !== 1087968824 && !replied.sender_chat) {
    user = replied.from;
  } else {
    const entity = (message.entities ?? []).find((e) => e.type === 'text_mention' && e.user);
    const first = args.split(/\s+/)[0] ?? '';
    if (entity) {
      user = entity.user;
      rest = args.replace(message.text.slice(entity.offset, entity.offset + entity.length), '').trim();
    } else if (/^@[A-Za-z0-9_]{3,}$/.test(first)) {
      const row = await db.select().from(members)
        .where(and(eq(members.chatId, ctx.chatId), eq(members.username, first.slice(1).toLowerCase()))).get();
      if (!row) return { error: 'unknown' };
      user = { id: row.userId, first_name: row.name, username: row.username };
      rest = args.slice(first.length).trim();
    }
  }
  if (!user) return { error: 'reply' };
  if (user.is_bot) return { error: 'bot' };
  if (!allowSelf && user.id === ctx.from?.id) return { error: 'self' };
  return { user: { id: user.id, name: nameOfUser(user), username: user.username ?? null }, rest };
}

export const link = (user) => mention(user.id, user.name);
export { getMember };

/** The text of a message with text mentions of people without a @username written as @#<id>. */
export function textWithMentions(message, raw = message.text ?? '') {
  const entities = (message.entities ?? []).filter((e) => e.type === 'text_mention' && e.user).sort((a, b) => b.offset - a.offset);
  let out = raw;
  for (const e of entities) out = `${out.slice(0, e.offset)}@#${e.user.id}${out.slice(e.offset + e.length)}`;
  return out;
}
