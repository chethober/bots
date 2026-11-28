// The new-member gate. A newcomer is muted until they prove they are a person: tap a button
// (mode 1) or pick the answer of a small sum (mode 2). Whoever hasn't within GATE_SEC is removed
// (they can rejoin). The deadline is a 'gate' row of the reminders table, so it is enforced by
// the tick like any reminder.

import { api, db } from 'sdk';
import { and, eq } from 'sdk/db';
import { reminders } from '../schema.js';
import { GATE_SEC } from './config.js';
import { mention } from './chat.js';
import { updatePool } from './ledger.js';
import { kick, logAction, mute, record, unmute } from './mod.js';
import { schedule } from './reminders.js';
import { t } from './strings.js';
import { esc, now } from './util.js';
import { sendWelcome } from './welcome.js';

/** The sum a gate row asks: derived from its id, so nothing about the answer is stored or sent. */
export function question(id) {
  const a = ((id * 7 + 3) % 9) + 1;
  const b = ((id * 5 + 2) % 9) + 1;
  const answer = a + b;
  const wrong = [1, -1, 2, -2, 3, -3].map((d) => answer + d).filter((n) => n >= 2).slice(0, 3);
  const options = [answer, ...wrong];
  const turn = id % options.length;
  return { a, b, answer, options: [...options.slice(turn), ...options.slice(0, turn)] };
}

const gateKey = (userId) => `gate:${userId}`;
const getGate = (chatId, userId) => db.select().from(reminders).where(and(eq(reminders.chatId, chatId), eq(reminders.srcKey, gateKey(userId)))).get();

/** Someone joined a group: mute them and ask. Returns false when the gate is off (nothing done). */
export async function gateNewcomer(pool, user, threadId = 0) {
  if (!pool.joinGate || user.is_bot) return false;
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || String(user.id);
  await db.delete(reminders).where(and(eq(reminders.chatId, pool.chatId), eq(reminders.srcKey, gateKey(user.id)))).run();
  const row = await schedule({ chatId: pool.chatId, threadId, kind: 'gate', text: `${user.id}:0`, dueAt: now() + GATE_SEC, createdBy: user.id, srcKey: gateKey(user.id) });
  if (!row) return true;
  try {
    await mute(pool.chatId, user.id, 0);
  } catch (e) {
    await db.delete(reminders).where(eq(reminders.id, row.id)).run();
    throw e;
  }
  const q = question(row.id);
  const minutes = Math.round(GATE_SEC / 60);
  const keyboard = pool.joinGate === 2
    ? [q.options.map((n) => ({ text: String(n), callback_data: `g:${user.id}:${n}` }))]
    : [[{ text: t(pool.locale, 'btn_gate_tap'), callback_data: `g:${user.id}:ok` }]];
  const sent = await api.sendMessage({
    chat_id: pool.chatId, message_thread_id: threadId || undefined, parse_mode: 'HTML',
    text: t(pool.locale, pool.joinGate === 2 ? 'gate_captcha' : 'gate_button', { name: mention(user.id, name), minutes, a: q.a, b: q.b }),
    reply_markup: { inline_keyboard: keyboard },
  });
  await db.update(reminders).set({ text: `${user.id}:${sent.message_id}` }).where(eq(reminders.id, row.id)).run();
  return true;
}

/** A tap on the gate's buttons. → the key of the toast to show. */
export async function gateButton(ctx, userId, answer) {
  if (ctx.from.id !== userId) return 'toast_gate_not_you';
  const row = await getGate(ctx.chatId, userId);
  if (!row || row.firedAt) return 'toast_gone';
  if (ctx.pool.joinGate === 2 ? Number(answer) !== question(row.id).answer : answer !== 'ok') return 'toast_gate_wrong';
  await db.delete(reminders).where(eq(reminders.id, row.id)).run();
  await unmute(ctx.chatId, userId, ctx.pool);
  const msgId = Number(row.text.split(':')[1]);
  if (msgId) await api.deleteMessage({ chat_id: ctx.chatId, message_id: msgId }).catch(() => {});
  await record(ctx.chatId, { id: userId, name: String(userId) }, 'gate', { reason: 'passed' });
  await sendWelcome(ctx.pool, ctx.from, row.threadId);
  return 'toast_gate_ok';
}

/** The deadline passed (called by the reminders' tick): remove the newcomer who never answered. */
export async function expireGate(row, pool) {
  const [userId, msgId] = row.text.split(':').map(Number);
  if (msgId) await api.deleteMessage({ chat_id: row.chatId, message_id: msgId }).catch(() => {});
  try {
    await kick(row.chatId, userId);
  } catch (e) {
    console.warn('gate kick failed', row.chatId, userId, e.description ?? e.message);
    return;
  }
  await record(row.chatId, { id: userId, name: String(userId) }, 'gate', { reason: 'timeout' });
  if (pool) await logAction(pool, t(pool.locale, 'loglead_gate', { id: userId, minutes: Math.round(GATE_SEC / 60) }));
}

/** /gate off | button | captcha */
export async function cmdGate(ctx) {
  const arg = ctx.args.trim().toLowerCase();
  if (!arg) return ctx.reply(ctx.t('gate_state', { mode: ctx.t(`gate_mode_${ctx.pool.joinGate}`) }));
  if (!(await ctx.needAdmin())) return;
  const mode = { off: 0, button: 1, captcha: 2 }[arg];
  if (mode == null) return ctx.reply(ctx.t('gate_usage'));
  await updatePool(ctx.chatId, { joinGate: mode });
  await ctx.reply(ctx.t('gate_set', { mode: ctx.t(`gate_mode_${mode}`), minutes: Math.round(GATE_SEC / 60) }));
}

