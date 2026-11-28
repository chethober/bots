// Member reports: /report (as a reply to a message) sends the admins a card where they can
// delete the message, warn the author, mute them, or dismiss it. The card goes to the admin log
// (an admin's DM or a private admin topic) when one is set, else to the chat itself.

import { api, db } from 'sdk';
import { and, asc, eq } from 'sdk/db';
import { reports } from '../schema.js';
import { isAdmin, mention, nameOfUser } from './chat.js';
import { messageLink } from './events.js';
import { getPool } from './ledger.js';
import { guarded } from './modcmds.js';
import { durationText, logAction, mute, record, warnAndAnnounce } from './mod.js';
import { t } from './strings.js';
import { clip, esc, now } from './util.js';

const REASON_MAX = 200;

const cardText = (locale, r, pool, footer = '') => {
  const link = messageLink(r.chatId, r.msgId);
  return [
    `🚩 <b>${t(locale, 'report_card', { id: r.id })}</b> · ${esc(pool?.title || '')}`,
    t(locale, 'report_about', { name: mention(r.targetId, r.targetName || String(r.targetId)), by: mention(r.reporterId, r.reporterName ?? String(r.reporterId)) }),
    r.reason ? t(locale, 'warn_reason', { reason: esc(r.reason) }) : '',
    link ? `<a href="${link}">${t(locale, 'report_open_msg')}</a>` : '',
    footer,
  ].filter(Boolean).join('\n');
};

const keyboard = (locale, id) => ({
  inline_keyboard: [
    [{ text: `🗑 ${t(locale, 'btn_rp_delete')}`, callback_data: `rp:${id}:d` }, { text: `⚠️ ${t(locale, 'btn_rp_warn')}`, callback_data: `rp:${id}:w` }],
    [{ text: `🔇 ${t(locale, 'btn_rp_mute')}`, callback_data: `rp:${id}:m` }, { text: `✅ ${t(locale, 'btn_rp_dismiss')}`, callback_data: `rp:${id}:x` }],
  ],
});

async function sendCard(pool, r, fallbackThread = 0) {
  const text = cardText(pool.locale, r, pool);
  const to = pool.logChat ?? pool.chatId;
  const thread = pool.logChat ? pool.logThread : fallbackThread;
  const send = (chat_id, message_thread_id) => api.sendMessage({
    chat_id, message_thread_id: message_thread_id || undefined, text, parse_mode: 'HTML',
    link_preview_options: { is_disabled: true }, reply_markup: keyboard(pool.locale, r.id),
  });
  try {
    return await send(to, thread);
  } catch (e) {
    if (to === pool.chatId) throw e;
    return send(pool.chatId, fallbackThread);
  }
}

export async function cmdReport(ctx) {
  const target = ctx.message.reply_to_message;
  if (!target || target.forum_topic_created || !target.from || target.from.is_bot || target.sender_chat) {
    return ctx.reply(ctx.t('report_usage'));
  }
  if (target.from.id === ctx.from?.id) return ctx.reply(ctx.t('err_report_self'));
  if (await isAdmin(ctx.chatId, target.from.id)) return ctx.reply(ctx.t('err_report_admin'));
  const reporter = ctx.actor();
  const rows = await db.insert(reports).values({
    chatId: ctx.chatId, targetId: target.from.id, targetName: nameOfUser(target.from), msgId: target.message_id, threadId: ctx.threadId,
    reporterId: reporter.id, reporterName: reporter.name, reason: clip(ctx.args, REASON_MAX), createdAt: now(), srcKey: `m:${ctx.message.message_id}`,
  }).onConflictDoNothing().returning();
  if (!rows[0]) return;
  await sendCard(ctx.pool, rows[0], ctx.threadId);
  await record(ctx.chatId, { id: target.from.id, name: nameOfUser(target.from) }, 'report', { reason: rows[0].reason, by: reporter });
  await api.deleteMessage({ chat_id: ctx.chatId, message_id: ctx.message.message_id }).catch(() => {});
  await ctx.say(ctx.t('report_sent'));
}

/** /reports posts the cards of the open reports again, so an admin can act on them here. */
export async function cmdReports(ctx) {
  if (!(await ctx.needAdmin())) return;
  const open = await db.select().from(reports).where(and(eq(reports.chatId, ctx.chatId), eq(reports.status, 'open'))).orderBy(asc(reports.id)).limit(5).all();
  if (!open.length) return ctx.reply(ctx.t('reports_empty'));
  for (const r of open) {
    await ctx.say(cardText(ctx.locale, r, ctx.pool), { reply_markup: keyboard(ctx.locale, r.id) });
  }
}

/**
 * A button on a report card. The tap can come from the admin's DM, so the admin check is made
 * against the reported chat. → { toast, text } (the card's new text, or null to leave it).
 */
export async function reportButton(from, id, action) {
  const r = await db.select().from(reports).where(eq(reports.id, id)).get();
  if (!r) return { toast: 'toast_gone' };
  if (!(await isAdmin(r.chatId, from.id))) return { toast: 'toast_admin_only' };
  if (r.status !== 'open') return { toast: 'toast_report_done' };
  const pool = await getPool(r.chatId);
  const by = { id: from.id, name: nameOfUser(from) };
  const who = { id: r.targetId, name: r.targetName || String(r.targetId) };
  const ctx = { reply: async () => {}, t: (k, v) => t(pool.locale, k, v), chatId: r.chatId };
  const ran = await guarded(ctx, async () => {
    if (action === 'd') await api.deleteMessage({ chat_id: r.chatId, message_id: r.msgId }).catch(() => {});
    if (action === 'w') {
      await warnAndAnnounce({ pool, who, reason: r.reason, by, send: (text, extra) => api.sendMessage({ chat_id: r.chatId, message_thread_id: r.threadId || undefined, text, parse_mode: 'HTML', ...extra }) });
    }
    if (action === 'm') {
      await mute(r.chatId, who.id, now() + pool.muteMin * 60);
      await record(r.chatId, who, 'mute', { reason: r.reason, by, until: now() + pool.muteMin * 60 });
      await logAction(pool, t(pool.locale, 'loglead_mute', { name: mention(who.id, who.name), by: esc(by.name), time: durationText(pool.muteMin * 60), reason: esc(r.reason) }));
    }
    return true;
  });
  if (!ran) return { toast: 'err_bot_rights_short' };
  const done = (await db.update(reports).set({ status: 'done', action, handledBy: from.id }).where(and(eq(reports.id, id), eq(reports.status, 'open'))).returning())[0];
  if (!done) return { toast: 'toast_report_done' };
  return { toast: 'toast_done', text: cardText(pool.locale, r, pool, `${t(pool.locale, `report_done_${action}`)} · ${esc(by.name)}`) };
}
