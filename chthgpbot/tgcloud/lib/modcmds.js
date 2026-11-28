// Admin commands for people: /warn /unwarn /warns /resetwarns /mute /unmute /kick, the ladder's
// settings (/warnlimit, /mutetime) and the admin log (/setlog). Admins only, except /warns.

import { api } from 'sdk';
import { db } from 'sdk';
import { and, eq } from 'sdk/db';
import { warns } from '../schema.js';
import { LOG_PAGE, MAX_MUTE_SEC, MAX_WARN_LIMIT } from './config.js';
import { link, targetOf } from './ctx.js';
import { isAdmin, mention } from './chat.js';
import { updatePool } from './ledger.js';
import { activeWarns, durationText, historyLines, isRightsError, kick, logAction, mute, record, unmute, warnAndAnnounce } from './mod.js';
import { clip, esc, now } from './util.js';
import { parseDuration } from './when.js';

const REASON_MAX = 200;

/** Runs a moderation action and turns "the bot isn't admin" into a hint instead of a stack trace. */
export async function guarded(ctx, fn) {
  try {
    return await fn();
  } catch (e) {
    if (isRightsError(e)) {
      await ctx.reply(ctx.t('err_bot_rights'));
      return null;
    }
    throw e;
  }
}

async function adminTarget(ctx, opts) {
  if (!(await ctx.needAdmin())) return null;
  const found = await targetOf(ctx, opts);
  if (found.error) {
    await ctx.reply(ctx.t(`err_target_${found.error}`));
    return null;
  }
  // Telegram doesn't let a bot restrict an admin, so say so rather than fail halfway.
  if (!opts?.allowAdmin && (await isAdmin(ctx.chatId, found.user.id))) {
    await ctx.reply(ctx.t('err_target_admin'));
    return null;
  }
  return found;
}

export async function cmdWarn(ctx) {
  const found = await adminTarget(ctx);
  if (!found) return;
  const reason = clip(found.rest, REASON_MAX);
  const by = ctx.actor();
  await guarded(ctx, () => warnAndAnnounce({ pool: ctx.pool, who: found.user, reason, by, send: (body, extra) => ctx.say(body, extra) }));
}

/** Removes the latest warning of a person (the ↩️ button on the warning, or /unwarn). */
export async function removeWarn(pool, who, by) {
  const list = await activeWarns(pool.chatId, who.id);
  if (!list.length) return null;
  await db.delete(warns).where(eq(warns.id, list[list.length - 1].id)).run();
  await record(pool.chatId, who, 'unwarn', { by });
  return list.length - 1;
}

export async function cmdUnwarn(ctx) {
  const found = await adminTarget(ctx, { allowAdmin: true });
  if (!found) return;
  const left = await removeWarn(ctx.pool, found.user, ctx.actor());
  if (left == null) return ctx.reply(ctx.t('warn_none', { name: link(found.user) }));
  await ctx.reply(ctx.t('unwarned', { name: link(found.user), count: left, limit: ctx.pool.warnLimit }));
  await logAction(ctx.pool, ctx.t('loglead_unwarn', { name: link(found.user), by: esc(ctx.actor().name) }));
}

export async function cmdResetWarns(ctx) {
  const found = await adminTarget(ctx, { allowAdmin: true });
  if (!found) return;
  await db.delete(warns).where(and(eq(warns.chatId, ctx.chatId), eq(warns.userId, found.user.id))).run();
  await record(ctx.chatId, found.user, 'reset', { by: ctx.actor() });
  await ctx.reply(ctx.t('warns_reset', { name: link(found.user) }));
  await logAction(ctx.pool, ctx.t('loglead_reset', { name: link(found.user), by: esc(ctx.actor().name) }));
}

/** /warns shows your own history; an admin can look at anyone's (reply or @user). */
export async function cmdWarns(ctx) {
  let user = ctx.actor();
  if (ctx.args || ctx.message.reply_to_message) {
    if (!(await ctx.needAdmin())) return;
    const found = await targetOf(ctx, { allowSelf: true });
    if (found.error) return ctx.reply(ctx.t(`err_target_${found.error}`));
    user = found.user;
  }
  const open = await activeWarns(ctx.chatId, user.id);
  const lines = await historyLines(ctx.locale, ctx.pool, user.id, LOG_PAGE);
  const head = ctx.t('warns_head', { name: mention(user.id, user.name), count: open.length, limit: ctx.pool.warnLimit });
  await ctx.reply(lines.length ? `${head}\n\n${lines.join('\n')}` : `${head}\n${ctx.t('warns_empty')}`);
}

/** "/mute [2h] [reason]": no time means until an admin unmutes. */
export async function cmdMute(ctx) {
  const found = await adminTarget(ctx);
  if (!found) return;
  const first = found.rest.split(/\s+/)[0] ?? '';
  const span = parseDuration(first);
  const reason = clip(span ? found.rest.slice(first.length).trim() : found.rest, REASON_MAX);
  const seconds = span ? Math.min(span, MAX_MUTE_SEC) : 0;
  const by = ctx.actor();
  await guarded(ctx, async () => {
    await mute(ctx.chatId, found.user.id, seconds ? now() + seconds : 0);
    await record(ctx.chatId, found.user, 'mute', { reason, by, until: seconds ? now() + seconds : null });
    const time = seconds ? durationText(seconds) : ctx.t('forever');
    await ctx.reply(ctx.t('muted', { name: link(found.user), time }) + (reason ? `\n${ctx.t('warn_reason', { reason: esc(reason) })}` : ''), {
      reply_markup: { inline_keyboard: [[{ text: ctx.t('btn_unmute'), callback_data: `w:m:${found.user.id}` }]] },
    });
    await logAction(ctx.pool, ctx.t('loglead_mute', { name: link(found.user), by: esc(by.name), time, reason: esc(reason) }));
  });
}

export async function cmdUnmute(ctx) {
  const found = await adminTarget(ctx, { allowAdmin: true });
  if (!found) return;
  await guarded(ctx, async () => {
    await unmute(ctx.chatId, found.user.id, ctx.pool);
    await record(ctx.chatId, found.user, 'unmute', { by: ctx.actor() });
    await ctx.reply(ctx.t('unmuted', { name: link(found.user) }));
    await logAction(ctx.pool, ctx.t('loglead_unmute', { name: link(found.user), by: esc(ctx.actor().name) }));
  });
}

export async function cmdKick(ctx) {
  const found = await adminTarget(ctx);
  if (!found) return;
  const reason = clip(found.rest, REASON_MAX);
  await guarded(ctx, async () => {
    await kick(ctx.chatId, found.user.id);
    await record(ctx.chatId, found.user, 'kick', { reason, by: ctx.actor() });
    await ctx.reply(ctx.t('kicked', { name: link(found.user) }));
    await logAction(ctx.pool, ctx.t('loglead_kick', { name: link(found.user), by: esc(ctx.actor().name), reason: esc(reason) }));
  });
}

export async function cmdWarnLimit(ctx) {
  if (!(await ctx.needAdmin())) return;
  const n = Number(ctx.args);
  if (!Number.isInteger(n) || n < 1 || n > MAX_WARN_LIMIT) {
    return ctx.reply(ctx.t('warnlimit_usage', { limit: ctx.pool.warnLimit, max: MAX_WARN_LIMIT }));
  }
  await updatePool(ctx.chatId, { warnLimit: n });
  await ctx.reply(ctx.t('warnlimit_set', { limit: n }));
}

export async function cmdMuteTime(ctx) {
  if (!(await ctx.needAdmin())) return;
  const sec = parseDuration(ctx.args.split(/\s+/)[0] ?? '');
  if (!sec || sec < 60 || sec > 30 * 86400) {
    return ctx.reply(ctx.t('mutetime_usage', { time: durationText(ctx.pool.muteMin * 60) }));
  }
  await updatePool(ctx.chatId, { muteMin: Math.round(sec / 60) });
  await ctx.reply(ctx.t('mutetime_set', { time: durationText(sec), second: durationText(sec * 7), third: '30d' }));
}

/**
 * /setlog sends the admin log to the admin's private chat with the bot (they must have started
 * it); sent inside a topic with `topic` it logs to that topic instead; `off` stops it.
 */
export async function cmdSetLog(ctx) {
  if (!(await ctx.needAdmin())) return;
  const arg = ctx.args.trim().toLowerCase();
  if (arg === 'off') {
    await updatePool(ctx.chatId, { logChat: null, logThread: 0 });
    return ctx.reply(ctx.t('log_off'));
  }
  if (arg === 'topic') {
    if (!ctx.threadId) return ctx.reply(ctx.t('log_topic_needed'));
    await updatePool(ctx.chatId, { logChat: ctx.chatId, logThread: ctx.threadId });
    return ctx.reply(ctx.t('log_topic_set'));
  }
  const actor = ctx.actor();
  if (ctx.from?.id !== actor.id || ctx.message.sender_chat) return ctx.reply(ctx.t('log_anon'));
  try {
    await api.sendMessage({ chat_id: actor.id, text: ctx.t('log_dm_hello', { title: esc(ctx.chat.title ?? '') }), parse_mode: 'HTML' });
  } catch {
    const username = (await api.getMe()).username;
    return ctx.reply(ctx.t('log_start_first', { bot: username }));
  }
  await updatePool(ctx.chatId, { logChat: actor.id, logThread: 0 });
  await ctx.reply(ctx.t('log_dm_set'));
}

/** The ↩️ Unwarn / 🔊 Unmute buttons under a warning or mute → the key of the answer's text. */
export async function modButton(ctx, parts) {
  const [kind, id] = parts;
  const who = { id: Number(id), name: String(id) };
  if (kind === 'u') return (await removeWarn(ctx.pool, who, ctx.actor())) == null ? 'toast_no_warn' : 'toast_unwarned';
  await unmute(ctx.chatId, who.id, ctx.pool);
  await record(ctx.chatId, who, 'unmute', { by: ctx.actor() });
  return 'toast_unmuted';
}
