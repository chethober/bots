// Reminders, birthdays and the small timers the moderation tools use ('unlock' ends a timed
// /lock, 'gate' ends a newcomer's time to prove they are a person). tgcloud has no cron, so due
// rows are sent by fireDue(), which runs at the start of every update and from endpoints/tick.js.

import { api, db } from 'sdk';
import { and, asc, eq, isNull, lte } from 'sdk/db';
import { reminders } from '../schema.js';
import { getMember, getPool, updatePool } from './ledger.js';
import { mention } from './chat.js';
import { parseBirthday, parseRemind } from './crewparse.js';
import { t } from './strings.js';
import { esc, now } from './util.js';
import { formatLocal, nextYearly, offsetLabel, parseOffset, untilText } from './when.js';

const LIST_MAX = 10;

export async function schedule({ chatId, threadId = 0, kind = 'reminder', text, dueAt, repeat = '', month = null, day = null, createdBy, srcKey }) {
  const rows = await db.insert(reminders).values({
    chatId, threadId, kind, text, dueAt, repeat, month, day, createdBy, createdAt: now(), srcKey,
  }).onConflictDoNothing().returning();
  return rows[0] ?? null;
}

export const cancelByKind = (chatId, kind) =>
  db.delete(reminders).where(and(eq(reminders.chatId, chatId), eq(reminders.kind, kind), isNull(reminders.firedAt))).run();

export const getReminder = (id) => db.select().from(reminders).where(eq(reminders.id, id)).get();

export const openReminders = (chatId, kind) =>
  db.select().from(reminders).where(and(eq(reminders.chatId, chatId), eq(reminders.kind, kind), isNull(reminders.firedAt)))
    .orderBy(asc(reminders.dueAt)).all();

/**
 * Sends everything that is due. `handlers` maps a kind to `async (row, pool)` for the kinds that
 * aren't plain messages. Each row is claimed first (firedAt, or a birthday's next date), so two
 * updates racing to run it can't send it twice. → how many were handled.
 */
export async function fireDue(handlers = {}, limit = 20) {
  const due = await db.select().from(reminders).where(and(isNull(reminders.firedAt), lte(reminders.dueAt, now())))
    .orderBy(asc(reminders.dueAt)).limit(limit).all();
  let done = 0;
  for (const row of due) {
    const pool = await getPool(row.chatId);
    const yearly = row.repeat === 'yearly' && row.month && row.day;
    const claimed = yearly
      ? await db.update(reminders).set({ dueAt: nextYearly({ month: row.month, day: row.day }, pool?.tzMin ?? 0, now() + 3600) })
        .where(and(eq(reminders.id, row.id), eq(reminders.dueAt, row.dueAt), isNull(reminders.firedAt))).returning()
      : await db.update(reminders).set({ firedAt: now() })
        .where(and(eq(reminders.id, row.id), isNull(reminders.firedAt))).returning();
    if (!claimed.length) continue;
    done++;
    try {
      if (handlers[row.kind]) await handlers[row.kind](row, pool);
      else await send(row, pool);
    } catch (e) {
      console.warn('reminder failed', row.id, e.description ?? e.message);
    }
  }
  return done;
}

async function send(row, pool) {
  const locale = pool?.locale ?? 'en';
  let text;
  if (row.kind === 'birthday') {
    text = t(locale, 'birthday_today', { name: esc(row.text) });
  } else {
    const who = (await getMember(row.chatId, row.createdBy))?.name;
    text = t(locale, 'reminder_due', { text: esc(row.text), by: mention(row.createdBy, who ?? '🔔') });
  }
  await api.sendMessage({
    chat_id: row.chatId, message_thread_id: row.threadId || undefined, text, parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });
}

const tzLine = (pool) => offsetLabel(pool.tzMin);

export async function cmdRemind(ctx) {
  const { pool } = ctx;
  const r = parseRemind(ctx.args, pool.tzMin, now());
  if (r.error) return ctx.reply(ctx.t(`err_${r.error.code}`, r.error.vars));
  const row = await schedule({
    chatId: ctx.chatId, threadId: ctx.threadId, text: r.text, dueAt: r.at, createdBy: ctx.actor().id, srcKey: `m:${ctx.message.message_id}`,
  });
  if (!row) return;
  await ctx.reply(ctx.t('remind_set', { when: formatLocal(r.at, pool.tzMin), gap: untilText(r.at - now()), tz: tzLine(pool) }), {
    reply_markup: { inline_keyboard: [[{ text: ctx.t('btn_cancel'), callback_data: `rm:c:${row.id}` }]] },
  });
}

const ownerOrAdmin = async (ctx, row) => row.createdBy === ctx.actor().id || (await ctx.isAdmin());

export async function cmdReminders(ctx) {
  const rows = (await openReminders(ctx.chatId, 'reminder')).slice(0, LIST_MAX);
  if (!rows.length) return ctx.reply(ctx.t('reminders_empty'));
  const lines = rows.map((r, i) => `${i + 1}. ${formatLocal(r.dueAt, ctx.pool.tzMin)} · ${esc(r.text)}`);
  await ctx.reply(`${ctx.t('reminders_head', { tz: tzLine(ctx.pool) })}\n${lines.join('\n')}`, {
    reply_markup: { inline_keyboard: rows.map((r, i) => [{ text: `✖ ${i + 1}`, callback_data: `rm:c:${r.id}` }]) },
  });
}

export async function cmdBirthday(ctx) {
  const b = parseBirthday(ctx.args);
  if (b.error) return ctx.reply(ctx.t(`err_${b.error.code}`));
  const { pool } = ctx;
  const dueAt = nextYearly(b, pool.tzMin, now());
  await db.insert(reminders).values({
    chatId: ctx.chatId, threadId: ctx.threadId, kind: 'birthday', text: b.name, dueAt, repeat: 'yearly', month: b.month, day: b.day,
    createdBy: ctx.actor().id, createdAt: now(), srcKey: `b:${b.name.toLowerCase()}`,
  }).onConflictDoUpdate({ target: [reminders.chatId, reminders.srcKey], set: { month: b.month, day: b.day, dueAt, firedAt: null, threadId: ctx.threadId } }).run();
  await ctx.reply(ctx.t('birthday_set', { name: esc(b.name), date: `${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')}`, tz: tzLine(pool) }));
}

export async function cmdBirthdays(ctx) {
  const rows = (await openReminders(ctx.chatId, 'birthday')).slice(0, 20);
  if (!rows.length) return ctx.reply(ctx.t('birthdays_empty'));
  const lines = rows.map((r) => `🎂 ${String(r.month).padStart(2, '0')}-${String(r.day).padStart(2, '0')} · ${esc(r.text)}`);
  await ctx.reply(`${ctx.t('birthdays_head')}\n${lines.join('\n')}`, {
    reply_markup: { inline_keyboard: rows.slice(0, 8).map((r) => [{ text: `✖ ${r.text}`.slice(0, 40), callback_data: `rm:c:${r.id}` }]) },
  });
}

/** /timezone +3:30 sets the group's UTC offset; reminders and birthdays use it. */
export async function cmdTimezone(ctx) {
  if (!ctx.args) return ctx.reply(ctx.t('tz_show', { tz: tzLine(ctx.pool) }));
  if (!(await ctx.needAdmin())) return;
  const tz = parseOffset(ctx.args);
  if (tz == null) return ctx.reply(ctx.t('tz_usage', { tz: tzLine(ctx.pool) }));
  await updatePool(ctx.chatId, { tzMin: tz });
  for (const b of await openReminders(ctx.chatId, 'birthday')) {
    await db.update(reminders).set({ dueAt: nextYearly(b, tz, now()) }).where(eq(reminders.id, b.id)).run();
  }
  await ctx.reply(ctx.t('tz_set', { tz: offsetLabel(tz) }));
}

/** The ✖ buttons on /remind, /reminders and /birthdays. → the key of the toast, or null. */
export async function cancelButton(ctx, id) {
  const row = await getReminder(id);
  if (!row || row.chatId !== ctx.chatId || row.firedAt) return 'toast_gone';
  if (!(await ownerOrAdmin(ctx, row))) return 'toast_not_yours';
  await db.delete(reminders).where(eq(reminders.id, id)).run();
  return 'toast_cancelled';
}

