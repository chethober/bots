// The quiet filters that run on every message of a group the bot is an admin of: links,
// forwards, media types and floods from non-admins are deleted (the flood is also muted for a
// few minutes), and message ids are remembered while cleanup tracking is on. Admins are never
// touched. The bot needs the "delete messages" and "restrict members" rights; without them
// nothing happens except one hint.

import { api, db } from 'sdk';
import { and, eq, lt } from 'sdk/db';
import { flood, msgLog } from '../schema.js';
import { FLOOD_MUTE_SEC, FLOOD_WINDOW_SEC } from './config.js';
import { isAdmin } from './chat.js';
import { isRightsError, logAction, mute, record, warnAndAnnounce } from './mod.js';
import { t } from './strings.js';
import { esc, now } from './util.js';

/** Media types an admin can block (pools.mediaBlock is a bitmask of these). */
export const MEDIA = { photo: 1, video: 2, sticker: 4, animation: 8, voice: 16, document: 32 };
export const MEDIA_KEYS = Object.keys(MEDIA);

/** The media types a message carries (a GIF is only an animation, though Telegram adds a document). */
export function mediaKinds(message) {
  if (message.animation) return ['animation'];
  const out = [];
  if (message.photo) out.push('photo');
  if (message.video) out.push('video');
  if (message.sticker) out.push('sticker');
  if (message.voice || message.audio || message.video_note) out.push('voice');
  if (message.document) out.push('document');
  return out;
}

const LINK_TYPES = new Set(['url', 'text_link']);
export const hasLink = (message) =>
  [...(message.entities ?? []), ...(message.caption_entities ?? [])].some((e) => LINK_TYPES.has(e.type));

export const isForward = (message) => Boolean((message.forward_origin || message.forward_date) && !message.is_automatic_forward);

const adminCache = new Map();
const ADMIN_TTL_MS = 60_000;

/** Whether a sender is an admin, remembered for a minute so filters don't ask Telegram every time. */
export async function isAdminCached(chatId, userId) {
  const key = `${chatId}:${userId}`;
  const hit = adminCache.get(key);
  if (hit && Date.now() - hit.at < ADMIN_TTL_MS) return hit.admin;
  const admin = await isAdmin(chatId, userId);
  if (adminCache.size > 500) adminCache.clear();
  adminCache.set(key, { admin, at: Date.now() });
  return admin;
}

const noticed = new Map();
/** Says something at most once a minute per chat and kind, so a filter isn't louder than the spam. */
async function notice(pool, kind, text, extra = {}) {
  const key = `${pool.chatId}:${kind}`;
  if (Date.now() - (noticed.get(key) ?? 0) < 60_000) return;
  noticed.set(key, Date.now());
  if (noticed.size > 500) noticed.clear();
  await api.sendMessage({ chat_id: pool.chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra }).catch(() => {});
}

export const filtersOn = (pool) => pool.linkMode > 0 || pool.fwdMode > 0 || pool.mediaBlock > 0 || pool.floodLimit > 0 || pool.trackIds > 0;

/** Why a message breaks the pool's policy: 'link' | 'fwd' | 'media' | null. */
export function violation(message, pool) {
  if (pool.linkMode > 0 && hasLink(message)) return 'link';
  if (pool.fwdMode > 0 && isForward(message)) return 'fwd';
  if (pool.mediaBlock > 0 && mediaKinds(message).some((k) => pool.mediaBlock & MEDIA[k])) return 'media';
  return null;
}

async function remove(message) {
  try {
    await api.deleteMessage({ chat_id: message.chat.id, message_id: message.message_id });
    return true;
  } catch (e) {
    if (!(e.description ?? '').includes('not found')) console.warn('filter delete failed', message.chat.id, e.description ?? e.message);
    return false;
  }
}

/** Counts a person's messages in a short window; true when they go over the limit. */
async function overFlood(pool, userId) {
  const at = now();
  const row = await db.select().from(flood).where(and(eq(flood.chatId, pool.chatId), eq(flood.userId, userId))).get();
  if (!row || at - row.windowAt >= FLOOD_WINDOW_SEC) {
    await db.insert(flood).values({ chatId: pool.chatId, userId, windowAt: at, count: 1 })
      .onConflictDoUpdate({ target: [flood.chatId, flood.userId], set: { windowAt: at, count: 1 } }).run();
    return false;
  }
  const count = row.count + 1;
  if (count > pool.floodLimit) {
    await db.update(flood).set({ windowAt: at, count: 0 }).where(eq(flood.id, row.id)).run();
    return true;
  }
  await db.update(flood).set({ count }).where(eq(flood.id, row.id)).run();
  return false;
}

/**
 * Applies the policy to one message. → true when the message was removed (the caller stops).
 * `edited` skips flood counting and id tracking, so an edit can't count twice.
 */
export async function screen(message, pool, { edited = false } = {}) {
  if (!filtersOn(pool) || !message.from || message.from.is_bot || message.sender_chat) return false;
  if (await isAdminCached(message.chat.id, message.from.id)) return false;
  const who = { id: message.from.id, name: [message.from.first_name, message.from.last_name].filter(Boolean).join(' ') || String(message.from.id) };
  const bot = { id: 0, name: t(pool.locale, 'log_bot') };

  if (pool.trackIds && !edited) {
    await db.insert(msgLog).values({ chatId: pool.chatId, userId: who.id, msgId: message.message_id, at: now() }).run();
  }

  const why = violation(message, pool);
  if (why) {
    if (!(await remove(message))) {
      await notice(pool, 'rights', t(pool.locale, 'err_bot_rights'));
      return false;
    }
    await record(pool.chatId, who, why, { by: bot });
    if (why === 'link' && pool.linkMode === 2) {
      try {
        await warnAndAnnounce({ pool, who, reason: t(pool.locale, 'reason_link'), by: bot, send: (text, extra) => api.sendMessage({ chat_id: pool.chatId, message_thread_id: message.is_topic_message ? message.message_thread_id : undefined, text, parse_mode: 'HTML', ...extra }) });
      } catch (e) {
        if (!isRightsError(e)) throw e;
        await notice(pool, 'rights', t(pool.locale, 'err_bot_rights'));
      }
    } else {
      await notice(pool, why, t(pool.locale, `removed_${why}`));
    }
    return true;
  }

  if (pool.floodLimit > 0 && !edited && (await overFlood(pool, who.id))) {
    await remove(message);
    try {
      await mute(pool.chatId, who.id, now() + FLOOD_MUTE_SEC);
      await record(pool.chatId, who, 'flood', { by: bot, until: now() + FLOOD_MUTE_SEC });
      await notice(pool, `flood:${who.id}`, t(pool.locale, 'flood_muted', { name: `<a href="tg://user?id=${who.id}">${esc(who.name)}</a>`, minutes: FLOOD_MUTE_SEC / 60 }));
      await logAction(pool, t(pool.locale, 'loglead_flood', { name: esc(who.name), minutes: FLOOD_MUTE_SEC / 60 }));
    } catch (e) {
      if (!isRightsError(e)) throw e;
      await notice(pool, 'rights', t(pool.locale, 'err_bot_rights'));
    }
    return true;
  }
  return false;
}

/** Drops message ids and flood counters that no longer matter (called from the tick). */
export async function prune() {
  const old = now() - 49 * 3600;
  await db.delete(msgLog).where(lt(msgLog.at, old)).run();
  await db.delete(flood).where(lt(flood.windowAt, now() - 3600)).run();
}
