// The private chat: the reply-keyboard home, your balances across groups (with the balances
// widget), how it works, About, language, and the rules of a group (/start rules_<chatId>).

import { api } from 'sdk';
import { ADMIN_IDS, BOT_USERNAME, SOURCE_URL } from './config.js';
import { drop, showCard, showHome, showScreen } from './screen.js';
import { getMember, getPool, poolState, poolsOfUser } from './ledger.js';
import { languageKeyboard, localeFor, LOCALE_NAMES, mainKeyboard, matchButton, setLocale } from './i18n.js';
import { parseCommand } from './parse.js';
import { aboutKeyboard, isTipCallback, onTipCallback, thankTip } from './tips.js';
import { helpTopic } from './group.js';
import { rulesText } from './welcome.js';
import { t } from './strings.js';
import { esc } from './util.js';
import { balanceView } from './views.js';

const ADD_RIGHTS = 'delete_messages+restrict_members+pin_messages+manage_topics+invite_users';
export const addToGroupKeyboard = (locale) => ({
  inline_keyboard: [[{ text: t(locale, 'btn_add_group'), url: `https://t.me/${BOT_USERNAME}?startgroup=true&admin=${ADD_RIGHTS}` }]],
});

async function sendHome(from, locale) {
  const name = esc([from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || '');
  return showHome(from.id, { text: `${t(locale, 'welcome', { name })}\n\n${t(locale, 'home')}`, reply_markup: mainKeyboard(locale) });
}

async function myView(locale, userId) {
  const mine = await poolsOfUser(userId);
  if (!mine.length) return { text: t(locale, 'my_none'), reply_markup: addToGroupKeyboard(locale) };
  return {
    text: t(locale, 'my_title'),
    reply_markup: { inline_keyboard: mine.map(({ pool }) => [{ text: `👥 ${pool.title || pool.chatId}`.slice(0, 60), callback_data: `pb:${pool.chatId}:s` }]) },
  };
}

async function showPool(userId, locale, chatId, mode) {
  const member = await getMember(chatId, userId);
  if (!member?.active) return showScreen(userId, { text: t(locale, 'not_in_pool') });
  const st = await poolState(chatId);
  const card = balanceView(locale, st, mode === 'd' ? 'd' : 's', { prefix: 'pb', chatId, back: true, userId, widget: true });
  return showCard(userId, card);
}

async function onButton(message, button, locale) {
  const chatId = message.chat.id;
  await drop(chatId, message.message_id);
  if (button === 'balances') return showScreen(chatId, await myView(locale, message.from.id));
  if (button === 'how') return showScreen(chatId, { text: t(locale, 'help') });
  if (button === 'about') return showScreen(chatId, { text: t(locale, 'about'), reply_markup: aboutKeyboard(locale, SOURCE_URL) });
  return showScreen(chatId, { text: t(locale, 'choose_language'), reply_markup: languageKeyboard() });
}

async function onCommand(message, { cmd, args }, locale) {
  const { from } = message;
  await drop(message.chat.id, message.message_id);
  if (cmd === 'start') {
    const rules = /^rules_(-?\d+)$/.exec(args);
    if (rules) {
      const pool = await getPool(Number(rules[1]));
      return showScreen(from.id, { text: (pool && rulesText(pool)) || t(locale, 'rules_none') });
    }
    return sendHome(from, locale);
  }
  if (cmd === 'help') return showScreen(from.id, { text: t(locale, helpTopic(args)) });
  if (cmd === 'about') return showScreen(from.id, { text: t(locale, 'about'), reply_markup: aboutKeyboard(locale, SOURCE_URL) });
  if (cmd === 'language') return showScreen(from.id, { text: t(locale, 'choose_language'), reply_markup: languageKeyboard() });
  if (cmd === 'balance' || cmd === 'balances') return showScreen(from.id, await myView(locale, from.id));
  return showScreen(from.id, { text: t(locale, 'group_only'), reply_markup: addToGroupKeyboard(locale) });
}

export async function onPrivate(message) {
  const locale = await localeFor(message.from);
  if (message.successful_payment) return thankTip(message, locale, ADMIN_IDS);
  const button = matchButton(message.text);
  if (button) return onButton(message, button, locale);
  const command = parseCommand(message.text, BOT_USERNAME);
  if (command) return onCommand(message, command, locale);
  if (message.text) await drop(message.chat.id, message.message_id);
  return sendHome(message.from, locale);
}

const answer = (q, text) => api.answerCallbackQuery({ callback_query_id: q.id, ...(text ? { text } : {}) }).catch(() => {});

export async function privateCallback(q, head, parts, data) {
  const locale = await localeFor(q.from);
  if (head === 'lang') {
    await setLocale(q.from.id, parts[0]);
    const next = await localeFor(q.from);
    await answer(q, t(next, 'language_set', { name: LOCALE_NAMES[next] ?? next }));
    return sendHome(q.from, next);
  }
  if (isTipCallback(data)) return onTipCallback(q, locale, aboutKeyboard(locale, SOURCE_URL));
  if (head === 'my') {
    await answer(q);
    return showScreen(q.from.id, await myView(locale, q.from.id));
  }
  if (head === 'pb') {
    await answer(q);
    return showPool(q.from.id, locale, Number(parts[0]), parts[1]);
  }
  return answer(q);
}
