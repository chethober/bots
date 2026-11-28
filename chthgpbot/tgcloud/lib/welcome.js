// Welcome message and rules for newcomers. The welcome is off until an admin turns it on; the
// previous welcome is deleted when the next newcomer arrives, so a busy group isn't a wall of them.

import { api } from 'sdk';
import { RULES_MAX, WELCOME_MAX } from './config.js';
import { BOT_USERNAME } from './config.js';
import { mention } from './chat.js';
import { updatePool } from './ledger.js';
import { t } from './strings.js';
import { clip, esc } from './util.js';

/** The welcome text for one person: the admin's own with {name} and {title} filled in, or the default. */
export function welcomeText(pool, name, id) {
  const who = mention(id, name);
  const custom = pool.welcome ? esc(pool.welcome).replaceAll('{name}', who).replaceAll('{title}', esc(pool.title || '')) : null;
  return custom ?? t(pool.locale, 'welcome_default', { name: who, title: esc(pool.title || '') });
}

export const rulesLink = (chatId) => `https://t.me/${BOT_USERNAME}?start=rules_${chatId}`;

/** Posts the welcome (if on), replacing the previous one. */
export async function sendWelcome(pool, user, threadId = 0) {
  if (!pool.welcomeOn) return;
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || String(user.id);
  const sent = await api.sendMessage({
    chat_id: pool.chatId, message_thread_id: threadId || undefined, text: welcomeText(pool, name, user.id), parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...(pool.rules ? { reply_markup: { inline_keyboard: [[{ text: t(pool.locale, 'btn_rules'), url: rulesLink(pool.chatId) }]] } } : {}),
  });
  if (pool.welcomeMsg) await api.deleteMessage({ chat_id: pool.chatId, message_id: pool.welcomeMsg }).catch(() => {});
  await updatePool(pool.chatId, { welcomeMsg: sent.message_id });
}

export async function cmdWelcome(ctx) {
  const arg = ctx.args.trim().toLowerCase();
  if (!arg) {
    return ctx.reply(ctx.t(ctx.pool.welcomeOn ? 'welcome_state_on' : 'welcome_state_off'));
  }
  if (!(await ctx.needAdmin())) return;
  if (arg !== 'on' && arg !== 'off') return ctx.reply(ctx.t('welcome_usage'));
  await updatePool(ctx.chatId, { welcomeOn: arg === 'on' ? 1 : 0 });
  await ctx.reply(ctx.t(arg === 'on' ? 'welcome_enabled' : 'welcome_disabled'));
}

export async function cmdSetWelcome(ctx) {
  if (!(await ctx.needAdmin())) return;
  const text = ctx.args.trim();
  if (!text) return ctx.reply(ctx.t('setwelcome_usage', { max: WELCOME_MAX }));
  if (text.toLowerCase() === 'default') {
    await updatePool(ctx.chatId, { welcome: null });
    return ctx.reply(ctx.t('welcome_reset'));
  }
  await updatePool(ctx.chatId, { welcome: clip(text, WELCOME_MAX), welcomeOn: 1 });
  await ctx.reply(ctx.t('welcome_saved'));
}

export async function cmdSetRules(ctx) {
  if (!(await ctx.needAdmin())) return;
  const text = ctx.args.trim();
  if (!text) return ctx.reply(ctx.t('setrules_usage', { max: RULES_MAX }));
  if (text.toLowerCase() === 'off') {
    await updatePool(ctx.chatId, { rules: null });
    return ctx.reply(ctx.t('rules_cleared'));
  }
  await updatePool(ctx.chatId, { rules: clip(text, RULES_MAX) });
  await ctx.reply(ctx.t('rules_saved'));
}

export const rulesText = (pool) => (pool.rules ? `📜 <b>${esc(pool.title || '')}</b>\n\n${esc(pool.rules)}` : null);

export async function cmdRules(ctx) {
  const text = rulesText(ctx.pool);
  await ctx.reply(text ?? ctx.t('rules_none'));
}
