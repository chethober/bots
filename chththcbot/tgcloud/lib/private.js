// The private chat: the reply-keyboard home, deep links (/start login_… and friends), the
// account card, notifications, devices, About and language. Groups are ignored: this bot has
// nothing to do there.

import { ADMIN_IDS, BOT_USERNAME, SOURCE_URL } from './config.js';
import { cancelPhone, onContact, showAccount } from './account.js';
import { openStart, parseStart } from './auth.js';
import { showDevices } from './devices.js';
import { languageKeyboard, localeFor, mainKeyboard, matchButton } from './i18n.js';
import { showPrefs } from './prefs.js';
import { drop, showHome, showScreen } from './screen.js';
import { getSetting } from './settings.js';
import { touchUser } from './stats.js';
import { STRINGS, t } from './strings.js';
import { aboutKeyboard, thankTip } from './tips.js';
import { esc } from './util.js';

export async function sendHome(from, locale) {
  const name = esc([from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || '');
  return showHome(from.id, { text: `${t(locale, 'welcome', { name })}\n\n${t(locale, 'home')}`, reply_markup: mainKeyboard(locale) });
}

const CANCELS = new Set(Object.values(STRINGS.btn_cancel));

const aboutCard = (locale) => ({ text: t(locale, 'about'), reply_markup: aboutKeyboard(locale, SOURCE_URL) });
const parseCommand = (text) => {
  const m = /^\/([a-z_]+)(?:@(\w+))?(?:\s+([\s\S]*))?$/i.exec(String(text ?? '').trim());
  if (!m || (m[2] && m[2].toLowerCase() !== BOT_USERNAME)) return null;
  return { cmd: m[1].toLowerCase(), args: (m[3] ?? '').trim() };
};

async function onButton(message, button, locale) {
  const { from, chat } = message;
  await drop(chat.id, message.message_id);
  if (button === 'account') return showAccount(from, locale);
  if (button === 'notifications') return showPrefs(from, locale);
  if (button === 'devices') return showDevices(from, locale);
  if (button === 'about') return showScreen(chat.id, aboutCard(locale));
  return showScreen(chat.id, { text: t(locale, 'choose_language'), reply_markup: languageKeyboard() });
}

async function onCommand(message, { cmd, args }, locale) {
  const { from, chat } = message;
  await drop(chat.id, message.message_id);
  if (cmd === 'start') {
    const link = parseStart(args);
    if (!link) return sendHome(from, locale);
    // Someone who arrives through a deep link has never seen the keyboard: give it to them first.
    if (!(await getSetting(`home:${chat.id}`))) await sendHome(from, locale);
    return openStart(from, locale, link);
  }
  if (cmd === 'account') return showAccount(from, locale);
  if (cmd === 'notifications') return showPrefs(from, locale);
  if (cmd === 'devices') return showDevices(from, locale);
  if (cmd === 'about') return showScreen(chat.id, aboutCard(locale));
  if (cmd === 'language') return showScreen(chat.id, { text: t(locale, 'choose_language'), reply_markup: languageKeyboard() });
  return sendHome(from, locale);
}

export async function onPrivate(message) {
  const locale = await localeFor(message.from);
  await touchUser(message.from.id);
  if (message.successful_payment) return thankTip(message, locale, ADMIN_IDS);
  if (message.contact) return onContact(message, locale);
  const text = String(message.text ?? '').trim();
  if (CANCELS.has(text)) {
    await drop(message.chat.id, message.message_id);
    return cancelPhone(message, locale);
  }
  const button = matchButton(text);
  if (button) return onButton(message, button, locale);
  const command = parseCommand(text);
  if (command) return onCommand(message, command, locale);
  if (message.text) await drop(message.chat.id, message.message_id);
  return sendHome(message.from, locale);
}
