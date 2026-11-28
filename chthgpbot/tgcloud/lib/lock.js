// Locking a chat (only admins can post) by hand, for a while, and automatically at night
// ("quiet hours"). The chat's own permissions are saved when it is locked and put back on unlock.

import { api } from 'sdk';
import { updatePool } from './ledger.js';
import { guarded } from './modcmds.js';
import { durationText, FALLBACK_PERMS as FALLBACK, logAction, NO_PERMS, record } from './mod.js';
import { cancelByKind, schedule } from './reminders.js';
import { t } from './strings.js';
import { esc, now } from './util.js';
import { clockText, inWindow, minuteOfDay, offsetLabel, parseClock, parseDuration, untilWindowEnd } from './when.js';
import { MAX_AHEAD } from './when.js';

/** Locks the chat. `by` is 'admin' or 'quiet'. Safe to call when it is already locked. */
export async function lockChat(pool, by) {
  let saved = pool.savedPerms;
  if (!pool.locked) {
    const chat = await api.getChat({ chat_id: pool.chatId });
    saved = JSON.stringify(chat.permissions ?? FALLBACK);
  }
  await api.setChatPermissions({ chat_id: pool.chatId, permissions: NO_PERMS, use_independent_chat_permissions: true });
  const patch = { locked: 1, lockBy: by, savedPerms: saved };
  await updatePool(pool.chatId, patch);
  return { ...pool, ...patch };
}

/** Puts the chat's permissions back. */
export async function unlockChat(pool) {
  let perms;
  try {
    perms = JSON.parse(pool.savedPerms ?? 'null');
  } catch {
    perms = null;
  }
  if (!perms || !perms.can_send_messages) perms = FALLBACK;
  await api.setChatPermissions({ chat_id: pool.chatId, permissions: perms, use_independent_chat_permissions: true });
  // An admin who opens the chat in the middle of quiet hours means it: leave it open until they end.
  const inQuiet = pool.quietOn && inWindow(minuteOfDay(now(), pool.tzMin), pool.quietFrom, pool.quietTo);
  const patch = { locked: 0, lockBy: '', savedPerms: null, quietSkip: inQuiet ? now() + untilWindowEnd(now(), pool.tzMin, pool.quietFrom, pool.quietTo) : pool.quietSkip };
  await updatePool(pool.chatId, patch);
  await cancelByKind(pool.chatId, 'unlock');
  return { ...pool, ...patch };
}

export async function cmdLock(ctx) {
  if (!(await ctx.needAdmin())) return;
  const span = parseDuration(ctx.args.split(/\s+/)[0] ?? '');
  if (ctx.args && !span) return ctx.reply(ctx.t('lock_usage'));
  if (span && span > MAX_AHEAD) return ctx.reply(ctx.t('lock_usage'));
  await guarded(ctx, async () => {
    await lockChat(ctx.pool, 'admin');
    await cancelByKind(ctx.chatId, 'unlock');
    if (span) await schedule({ chatId: ctx.chatId, kind: 'unlock', text: '', dueAt: now() + span, createdBy: ctx.actor().id, srcKey: `unlock:${now()}` });
    await record(ctx.chatId, null, 'lock', { by: ctx.actor(), until: span ? now() + span : null });
    await ctx.say(ctx.t(span ? 'locked_for' : 'locked', { time: span ? durationText(span) : '' }));
    await logAction(ctx.pool, ctx.t('loglead_lock', { by: esc(ctx.actor().name), time: span ? durationText(span) : ctx.t('forever') }));
  });
}

export async function cmdUnlock(ctx) {
  if (!(await ctx.needAdmin())) return;
  if (!ctx.pool.locked) return ctx.reply(ctx.t('not_locked'));
  await guarded(ctx, async () => {
    await unlockChat(ctx.pool);
    await record(ctx.chatId, null, 'unlock', { by: ctx.actor() });
    await ctx.say(ctx.t('unlocked'));
    await logAction(ctx.pool, ctx.t('loglead_unlock', { by: esc(ctx.actor().name) }));
  });
}

/** The timed unlock a /lock <time> left behind fired. */
export async function autoUnlock(chatId, pool) {
  if (!pool?.locked || pool.lockBy === 'quiet') return;
  try {
    await unlockChat(pool);
    await record(chatId, null, 'unlock', { reason: 'timer' });
    await api.sendMessage({ chat_id: chatId, text: t(pool.locale, 'unlocked'), parse_mode: 'HTML' });
  } catch (e) {
    console.warn('auto unlock failed', chatId, e.description ?? e.message);
  }
}

/** /quiet 23:00 07:00 · /quiet off · /quiet (shows the schedule). */
export async function cmdQuiet(ctx) {
  if (!(await ctx.needAdmin())) return;
  const parts = ctx.args.split(/\s+/).filter(Boolean);
  const { pool } = ctx;
  if (!parts.length) {
    return ctx.reply(pool.quietOn
      ? ctx.t('quiet_on', { from: clockText(pool.quietFrom), to: clockText(pool.quietTo), tz: offsetLabel(pool.tzMin) })
      : ctx.t('quiet_usage', { tz: offsetLabel(pool.tzMin) }));
  }
  if (parts[0].toLowerCase() === 'off') {
    await updatePool(ctx.chatId, { quietOn: 0 });
    if (pool.locked && pool.lockBy === 'quiet') await guarded(ctx, () => unlockChat(pool));
    return ctx.reply(ctx.t('quiet_off'));
  }
  const from = parseClock(parts[0]);
  const to = parseClock(parts[1] ?? '');
  if (from == null || to == null || from === to) return ctx.reply(ctx.t('quiet_usage', { tz: offsetLabel(pool.tzMin) }));
  await updatePool(ctx.chatId, { quietOn: 1, quietFrom: from, quietTo: to, quietSkip: 0 });
  await ctx.reply(ctx.t('quiet_set', { from: clockText(from), to: clockText(to), tz: offsetLabel(pool.tzMin) }));
  await syncQuiet({ ...pool, quietOn: 1, quietFrom: from, quietTo: to, quietSkip: 0 });
}

/**
 * Locks the chat when quiet hours begin and opens it when they end. Runs at the start of every
 * update in the group and from the tick, so it is as prompt as the chat is busy (or the tick is).
 * → the pool, as it is after.
 */
export async function syncQuiet(pool) {
  if (!pool.quietOn) return pool;
  const at = now();
  const quiet = inWindow(minuteOfDay(at, pool.tzMin), pool.quietFrom, pool.quietTo);
  try {
    if (quiet && !pool.locked && at >= pool.quietSkip) {
      const next = await lockChat(pool, 'quiet');
      await record(pool.chatId, null, 'lock', { reason: 'quiet', until: at + untilWindowEnd(at, pool.tzMin, pool.quietFrom, pool.quietTo) });
      await api.sendMessage({ chat_id: pool.chatId, text: t(pool.locale, 'quiet_start', { to: clockText(pool.quietTo) }), parse_mode: 'HTML' }).catch(() => {});
      return next;
    }
    if (!quiet && pool.locked && pool.lockBy === 'quiet') {
      const next = await unlockChat(pool);
      await record(pool.chatId, null, 'unlock', { reason: 'quiet' });
      await api.sendMessage({ chat_id: pool.chatId, text: t(pool.locale, 'quiet_end'), parse_mode: 'HTML' }).catch(() => {});
      return next;
    }
  } catch (e) {
    console.warn('quiet hours failed', pool.chatId, e.description ?? e.message);
    await updatePool(pool.chatId, { quietSkip: at + 1800 });
  }
  return pool;
}
