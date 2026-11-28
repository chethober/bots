// Every inline button. Private chat: language, tip, balances, report cards. Group: expense
// buttons, RSVP, lists, reminders, warnings, the gate, purge confirms and the settings panel.
//   j b s h u r d   expenses     e   events     l   lists      rm:c  reminders   w   warn/mute
//   g   join gate    pg  purge   cfg settings   rp  reports    gl   group language
//   lang tip…  my  pb   private chat

import { api } from 'sdk';
import { makeCtx } from './ctx.js';
import { isAdmin, nameOfUser } from './chat.js';
import { expenseButton } from './expense.js';
import { eventButton } from './events.js';
import { listButton } from './lists.js';
import { cancelButton } from './reminders.js';
import { modButton } from './modcmds.js';
import { gateButton } from './gate.js';
import { purgeButton } from './purge.js';
import { panelButton } from './panel.js';
import { reportButton } from './reports.js';
import { ensurePool, updatePool } from './ledger.js';
import { languageKeyboard, normalizeLocale } from './i18n.js';
import { isTipCallback, onTipCallback, aboutKeyboard } from './tips.js';
import { privateCallback } from './private.js';
import { SOURCE_URL } from './config.js';
import { isRightsError } from './mod.js';
import { reportError } from './report.js';
import { t } from './strings.js';

const answer = (q, text, alert = false) => api.answerCallbackQuery({ callback_query_id: q.id, ...(text ? { text: text.slice(0, 190) } : {}), show_alert: alert }).catch(() => {});

const edit = (q, view) => api.editMessageText({
  chat_id: q.message.chat.id, message_id: q.message.message_id, text: view.text, parse_mode: 'HTML',
  link_preview_options: { is_disabled: true }, ...(view.reply_markup && { reply_markup: view.reply_markup }),
}).catch((e) => { if (!/not modified/i.test(e.description ?? '')) console.warn('edit failed', e.description); });

/** The context of a button in a group: `from` is who tapped, the message is the bot's own. */
async function groupCtx(q) {
  const pool = await ensurePool(q.message.chat);
  const ctx = makeCtx({ message: q.message, pool, cmd: '', args: '', text: '' });
  let admin = null;
  ctx.from = q.from;
  ctx.queryId = q.id;
  ctx.isAdmin = () => (admin ??= isAdmin(ctx.chatId, q.from.id));
  ctx.actor = () => ({ id: q.from.id, name: nameOfUser(q.from) });
  return ctx;
}

const toastOf = (ctx, key) => (key ? ctx.t(key) : undefined);

async function groupCallback(q, head, parts) {
  const ctx = await groupCtx(q);
  const done = (key, alert = false) => answer(q, toastOf(ctx, key), alert);

  if (head === 'gl') {
    if (!(await ctx.isAdmin())) return done('toast_admin_only');
    const locale = normalizeLocale(parts[0]);
    await updatePool(ctx.chatId, { locale });
    await answer(q, t(locale, 'pool_language_set'));
    return edit(q, { text: t(locale, 'pool_language_set') });
  }
  if (['j', 'b', 's', 'h', 'u', 'r', 'd'].includes(head)) {
    const res = await expenseButton(ctx, head, parts);
    return answer(q, res?.text, Boolean(res?.text && res.text.length > 60));
  }
  if (head === 'e') return done(await eventButton(ctx, Number(parts[0]), parts[1]));
  if (head === 'l') {
    const res = await listButton(ctx, Number(parts[0]), parts[1], Number(parts[2]));
    if (res.card) await edit(q, res.card);
    return done(res.toast);
  }
  if (head === 'rm') return done(await cancelButton(ctx, Number(parts[1])).then(async (key) => {
    if (key === 'toast_cancelled') await api.deleteMessage({ chat_id: ctx.chatId, message_id: q.message.message_id }).catch(() => {});
    return key;
  }));
  if (head === 'w') {
    if (!(await ctx.isAdmin())) return done('toast_admin_only');
    const key = await modButton(ctx, parts);
    await api.editMessageReplyMarkup({ chat_id: ctx.chatId, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    return done(key);
  }
  if (head === 'g') return done(await gateButton(ctx, Number(parts[0]), parts[1]));
  if (head === 'pg') {
    const res = await purgeButton(ctx, parts);
    if (res.text) await edit(q, { text: res.text });
    return done(res.toast);
  }
  if (head === 'cfg') {
    const res = await panelButton(ctx, parts.join(':'));
    if (res.lang) {
      await answer(q);
      return ctx.say(ctx.t('choose_pool_language'), { reply_markup: languageKeyboard('gl') });
    }
    if (res.view) await edit(q, res.view);
    return done(res.toast);
  }
  return answer(q);
}

export default async function onCallback(q) {
  const data = q.data ?? '';
  const [head, ...parts] = data.split(':');
  const chat = q.message?.chat;
  try {
    if (head === 'rp') {
      const res = await reportButton(q.from, Number(parts[0]), parts[1]);
      const locale = normalizeLocale(q.from.language_code);
      if (res.text && q.message) await edit(q, { text: res.text });
      return answer(q, res.toast ? t(locale, res.toast) : undefined);
    }
    if (!chat) return answer(q);
    if (chat.type === 'private') return await privateCallback(q, head, parts, data);
    if (isTipCallback(data)) {
      const pool = await ensurePool(chat);
      return onTipCallback(q, pool.locale, aboutKeyboard(pool.locale, SOURCE_URL));
    }
    if (chat.type === 'group' || chat.type === 'supergroup') return await groupCallback(q, head, parts);
  } catch (e) {
    if (isRightsError(e)) {
      const pool = chat ? await ensurePool(chat).catch(() => null) : null;
      return answer(q, t(pool?.locale ?? 'en', 'err_bot_rights_short'), true);
    }
    console.error('callback failed', data, e);
    await reportError(`cb.${head}`, e);
    return answer(q, t('en', 'err_generic'), true);
  }
  return answer(q);
}

