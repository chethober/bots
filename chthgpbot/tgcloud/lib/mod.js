// Quiet moderation for admins: warnings that lead to a mute (a ladder: each time someone
// reaches the limit again the mute is longer), mutes, kicks, the action log, and the rights the
// bot needs. Everything here is admin-gated by the caller (lib/modcmds.js, lib/guard.js).

import { api, BotApiError, db } from 'sdk';
import { and, desc, eq, gt } from 'sdk/db';
import { modlog, warns } from '../schema.js';
import { MAX_MUTE_SEC } from './config.js';
import { t } from './strings.js';
import { esc, now } from './util.js';
import { mention } from './chat.js';
import { formatLocal, untilText } from './when.js';

const FLAGS = [
  'can_send_messages', 'can_send_audios', 'can_send_documents', 'can_send_photos', 'can_send_videos',
  'can_send_video_notes', 'can_send_voice_notes', 'can_send_polls', 'can_send_other_messages',
  'can_add_web_page_previews', 'can_invite_users', 'can_pin_messages', 'can_change_info', 'can_manage_topics',
];
const flagsOf = (on) => Object.fromEntries(FLAGS.map((f) => [f, on]));

/** Permissions with everything switched off (a mute, a lock) and with everything on (lifting one). */
export const NO_PERMS = flagsOf(false);
export const ALL_PERMS = flagsOf(true);

/** Telegram treats an until_date under 30 s or over 366 days away as "forever". */
export async function mute(chatId, userId, untilSec) {
  await api.restrictChatMember({
    chat_id: chatId, user_id: userId, permissions: NO_PERMS, use_independent_chat_permissions: true,
    ...(untilSec ? { until_date: untilSec } : {}),
  });
}

// What a member may do when the chat's own permissions can't be read: talk and post, no admin powers.
export const FALLBACK_PERMS = { ...ALL_PERMS, can_change_info: false, can_pin_messages: false, can_manage_topics: false };

const complete = (perms) => Object.fromEntries(FLAGS.map((f) => [f, perms?.[f] === true]));

/** The permissions an ordinary member of the chat has: the chat's defaults (the saved ones while it is locked). */
export async function memberPermissions(chatId, pool = null) {
  if (pool?.locked && pool.savedPerms) {
    try {
      const saved = JSON.parse(pool.savedPerms);
      if (saved?.can_send_messages) return complete(saved);
    } catch { /* fall through to the chat's own */ }
  }
  const chat = await api.getChat({ chat_id: chatId }).catch(() => null);
  return chat?.permissions?.can_send_messages ? complete(chat.permissions) : FALLBACK_PERMS;
}

/** Lifts a restriction: the person gets the chat's ordinary member permissions back (never admin powers). */
export async function unmute(chatId, userId, pool = null) {
  await api.restrictChatMember({ chat_id: chatId, user_id: userId, permissions: await memberPermissions(chatId, pool), use_independent_chat_permissions: true });
}

/** Removes a person from the chat but lets them come back (ban, then unban). */
export async function kick(chatId, userId) {
  await api.banChatMember({ chat_id: chatId, user_id: userId });
  await api.unbanChatMember({ chat_id: chatId, user_id: userId, only_if_banned: true }).catch(() => {});
}

/** Is this the Bot API refusing because the bot isn't an admin with the right to do it? */
export const isRightsError = (e) =>
  e instanceof BotApiError && /not enough rights|administrator|can't be|CHAT_ADMIN_REQUIRED|rights/i.test(e.description ?? '');

export const durationText = (sec) => untilText(sec);

/** Writes a line of the history. `who` and `by` are { id, name } (by.id 0 = the bot's own filters). */
export async function record(chatId, who, kind, { reason = '', by = null, until = null } = {}) {
  await db.insert(modlog).values({
    chatId, userId: who?.id ?? 0, userName: who?.name ?? null, kind, reason: reason ?? '',
    byId: by?.id ?? 0, byName: by?.name ?? null, until, createdAt: now(),
  }).run();
}

/**
 * Tells the admin log (an admin's DM, or a private admin topic of the chat) what happened. A log
 * that can't be reached (the admin never started the bot, was removed…) is dropped silently.
 */
export async function logAction(pool, text) {
  if (!pool?.logChat) return;
  await api.sendMessage({
    chat_id: pool.logChat, message_thread_id: pool.logThread || undefined, text: `🛡 <b>${esc(pool.title || '')}</b>\n${text}`,
    parse_mode: 'HTML', link_preview_options: { is_disabled: true },
  }).catch((e) => console.warn('admin log failed', pool.chatId, e.description ?? e.message));
}

export const activeWarns = (chatId, userId) =>
  db.select().from(warns).where(and(eq(warns.chatId, chatId), eq(warns.userId, userId))).orderBy(warns.id).all();

/** How long the next ladder mute is: the pool's mute time, then 7×, then 30 days. */
export function ladderSeconds(pool, rung) {
  const base = Math.max(1, pool.muteMin) * 60;
  return Math.min([base, base * 7, 30 * 86400][Math.min(rung, 2)], MAX_MUTE_SEC);
}

/**
 * Gives a warning. At the pool's limit the warnings are cleared and the person is muted for the
 * next rung of the ladder. → { count, limit, mutedFor (seconds) | null, rung }.
 */
export async function addWarn(pool, who, reason, by) {
  const { chatId } = pool;
  await db.insert(warns).values({ chatId, userId: who.id, reason: reason ?? '', byId: by?.id ?? 0, createdAt: now() }).run();
  await record(chatId, who, 'warn', { reason, by });
  const count = (await activeWarns(chatId, who.id)).length;
  if (count < pool.warnLimit) return { count, limit: pool.warnLimit, mutedFor: null, rung: 0 };
  const rung = await db.$count(modlog, and(eq(modlog.chatId, chatId), eq(modlog.userId, who.id), eq(modlog.kind, 'laddermute'), gt(modlog.createdAt, now() - 90 * 86400)));
  const mutedFor = ladderSeconds(pool, rung);
  await mute(chatId, who.id, now() + mutedFor);
  await db.delete(warns).where(and(eq(warns.chatId, chatId), eq(warns.userId, who.id))).run();
  await record(chatId, who, 'laddermute', { reason: `${count}/${pool.warnLimit}`, by, until: now() + mutedFor });
  return { count, limit: pool.warnLimit, mutedFor, rung };
}

/** The last entries of a person's history (newest first) as text lines. */
export async function historyLines(locale, pool, userId, limit) {
  const rows = await db.select().from(modlog).where(and(eq(modlog.chatId, pool.chatId), eq(modlog.userId, userId)))
    .orderBy(desc(modlog.id)).limit(limit).all();
  return rows.map((r) => {
    const by = r.byId ? esc(r.byName || `#${r.byId}`) : t(locale, 'log_bot');
    const reason = r.reason ? `: ${esc(r.reason)}` : '';
    const until = r.until ? ` → ${formatLocal(r.until, pool.tzMin)}` : '';
    return `${formatLocal(r.createdAt, pool.tzMin)} · ${t(locale, `log_${r.kind}`)}${reason}${until} · ${by}`;
  });
}

/**
 * Warns, tells the chat (through `send(text, extra)`) and the admin log, and applies the ladder's
 * mute at the limit. Used by /warn, the report buttons and the link filter's warn mode.
 */
export async function warnAndAnnounce({ pool, who, reason, by, send }) {
  const r = await addWarn(pool, who, reason, by);
  const name = mention(who.id, who.name);
  const why = reason ? `\n${t(pool.locale, 'warn_reason', { reason: esc(reason) })}` : '';
  if (r.mutedFor) {
    const time = durationText(r.mutedFor);
    await send(t(pool.locale, 'warn_muted', { name, count: r.count, limit: r.limit, time }) + why);
    await logAction(pool, t(pool.locale, 'loglead_laddermute', { name, by: esc(by.name), time, reason: esc(reason) }));
  } else {
    await send(t(pool.locale, 'warned', { name, count: r.count, limit: r.limit }) + why, {
      reply_markup: { inline_keyboard: [[{ text: t(pool.locale, 'btn_unwarn'), callback_data: `w:u:${who.id}` }]] },
    });
    await logAction(pool, t(pool.locale, 'loglead_warn', { name, by: esc(by.name), count: r.count, limit: r.limit, reason: esc(reason) }));
  }
  return r;
}
