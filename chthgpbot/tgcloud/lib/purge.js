// Mass cleanup, always with a confirm button. `/purge` as a reply deletes every message from that
// one down to the command; `/purge 10` as a reply (or with a @user) deletes that person's last
// 10 messages the bot has seen, which needs cleanup tracking (message ids kept for 48 h).
// Telegram lets bots delete messages up to 48 hours old, 100 at a time.

import { api, db } from 'sdk';
import { and, desc, eq, inArray } from 'sdk/db';
import { msgLog } from '../schema.js';
import { isAdmin, mention, nameOfUser } from './chat.js';
import { link, targetOf } from './ctx.js';
import { guarded } from './modcmds.js';
import { logAction, record } from './mod.js';
import { t } from './strings.js';
import { esc } from './util.js';

const MAX_RANGE = 200;
const MAX_USER = 100;

async function deleteIds(chatId, ids) {
  let deleted = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    try {
      await api.deleteMessages({ chat_id: chatId, message_ids: batch });
      deleted += batch.length;
    } catch (e) {
      console.warn('purge batch failed', chatId, e.description ?? e.message);
    }
  }
  return deleted;
}

const confirmKeyboard = (locale, data) => ({
  inline_keyboard: [[{ text: `🗑 ${t(locale, 'btn_confirm_delete')}`, callback_data: data }, { text: t(locale, 'btn_cancel'), callback_data: 'pg:x' }]],
});

export async function cmdPurge(ctx) {
  if (!(await ctx.needAdmin())) return;
  const { message } = ctx;
  const n = Number(ctx.args.split(/\s+/).find((w) => /^\d+$/.test(w)));
  if (!Number.isInteger(n) || n < 1) {
    const from = message.reply_to_message?.message_id;
    if (!from || message.reply_to_message.forum_topic_created) return ctx.reply(ctx.t('purge_usage', { max: MAX_USER }));
    const to = message.message_id;
    if (to - from + 1 > MAX_RANGE) return ctx.reply(ctx.t('err_purge_range', { max: MAX_RANGE }));
    return ctx.reply(ctx.t('purge_confirm_range', { count: to - from + 1 }), { reply_markup: confirmKeyboard(ctx.locale, `pg:r:${from}:${to}`) });
  }
  if (n > MAX_USER) return ctx.reply(ctx.t('purge_usage', { max: MAX_USER }));
  if (!ctx.pool.trackIds) return ctx.reply(ctx.t('err_purge_tracking'));
  const found = await targetOf({ ...ctx, args: ctx.args.replace(/\b\d+\b/, '').trim() });
  if (found.error) return ctx.reply(ctx.t(`err_target_${found.error}`));
  const have = await db.$count(msgLog, and(eq(msgLog.chatId, ctx.chatId), eq(msgLog.userId, found.user.id)));
  if (!have) return ctx.reply(ctx.t('purge_nothing', { name: link(found.user) }));
  await ctx.reply(ctx.t('purge_confirm_user', { name: link(found.user), count: Math.min(n, have) }), {
    reply_markup: confirmKeyboard(ctx.locale, `pg:u:${found.user.id}:${n}`),
  });
}

/** The confirm / cancel buttons. → { toast, text } (the confirm message's new text). */
export async function purgeButton(ctx, parts) {
  if (!(await isAdmin(ctx.chatId, ctx.from.id))) return { toast: 'toast_admin_only' };
  const [kind, a, b] = parts;
  if (kind === 'x') return { toast: 'toast_cancelled', text: ctx.t('purge_cancelled') };
  const by = { id: ctx.from.id, name: nameOfUser(ctx.from) };
  let count = 0;
  let who = null;
  const ran = await guarded(ctx, async () => {
    if (kind === 'r') {
      const from = Number(a);
      const to = Math.min(Number(b), from + MAX_RANGE - 1);
      count = await deleteIds(ctx.chatId, Array.from({ length: to - from + 1 }, (_, i) => from + i));
    } else {
      const rows = await db.select().from(msgLog).where(and(eq(msgLog.chatId, ctx.chatId), eq(msgLog.userId, Number(a))))
        .orderBy(desc(msgLog.id)).limit(Math.min(Number(b), MAX_USER)).all();
      count = await deleteIds(ctx.chatId, rows.map((r) => r.msgId));
      await db.delete(msgLog).where(inArray(msgLog.id, rows.map((r) => r.id))).run();
      who = { id: Number(a), name: String(a) };
    }
    return true;
  });
  if (!ran) return { toast: 'err_bot_rights_short' };
  await record(ctx.chatId, who, 'purge', { reason: String(count), by });
  await logAction(ctx.pool, t(ctx.locale, 'loglead_purge', { by: esc(by.name), count, who: who ? mention(who.id, who.name) : '—' }));
  return { toast: 'toast_done', text: ctx.t('purge_done', { count }) };
}
