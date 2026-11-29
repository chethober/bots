// 🔑 My account: the card (a widget in the private chat, text as the fallback), the optional
// phone share for café stamp matching, and the Shop Mini App launcher.
//
// The phone number is only ever read from a contact the person shares about themselves, is sent
// straight to CHTH ID, and is not stored here. It is optional and can be removed.
//
// Callback data: ph (ask for the number)  phx (remove it)

import { ID_WEB_URL, SHOP_URL } from './config.js';
import { idCall, tgUser } from './id_client.js';
import { errorText } from './auth.js';
import { RTL, mainKeyboard } from './i18n.js';
import { drop, showCard, showScreen } from './screen.js';
import { bump } from './stats.js';
import { t } from './strings.js';
import { answer } from './ui.js';
import { clip, esc } from './util.js';

const PHONE = /^\+?[0-9]{7,15}$/;

export async function accountCard(from, locale) {
  const r = await idCall('account', { user: tgUser(from) });
  if (!r.ok) return { text: errorText(locale, r.error), parse_mode: 'HTML' };
  if (!r.linked) {
    return { text: t(locale, 'acct_unlinked'), parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: t(locale, 'btn_sign_in'), url: ID_WEB_URL }]] } };
  }
  const name = clip(r.name || from.first_name || '', 40);
  const pro = r.plan === 'pro';
  const rows = [
    [t(locale, 'acct_plan'), t(locale, pro ? 'acct_plan_pro' : 'acct_plan_free'), pro],
    ...(r.google ? [['Google', clip(r.google, 40), true]] : []),
    ...(r.telegram ? [['Telegram', clip(r.telegram, 40), true]] : []),
    [t(locale, 'acct_phone'), t(locale, r.phone ? 'acct_phone_on' : 'acct_phone_off'), Boolean(r.phone)],
  ];
  const text = [`🔑 <b>${esc(name)}</b>`, '', ...rows.map(([k, v]) => `${esc(k)}: ${esc(v)}`)].join('\n');
  const keyboard = [
    [{ text: t(locale, 'btn_open_id'), url: ID_WEB_URL }, { text: t(locale, 'btn_shop'), web_app: { url: SHOP_URL } }],
    [r.phone ? { text: t(locale, 'btn_phone_clear'), callback_data: 'phx' } : { text: t(locale, 'btn_phone'), callback_data: 'ph' }],
  ];
  return {
    text,
    parse_mode: 'HTML',
    keyboard,
    widget: { kind: 'account', data: { n: name, b: pro ? 'PRO' : '', r: RTL.has(locale) ? 1 : 0, a: rows.map(([k, v, on]) => [clip(k, 20), clip(v, 40), on ? 1 : 0]) } },
    reply_markup: { inline_keyboard: keyboard },
  };
}

export const showAccount = async (from, locale) => showCard(from.id, await accountCard(from, locale));

/** ph: ask for the contact with a one-time reply keyboard. */
export async function onPhoneAsk(q, locale) {
  await answer(q);
  return showScreen(q.from.id, {
    text: t(locale, 'phone_ask'),
    reply_markup: { keyboard: [[{ text: t(locale, 'btn_share_contact'), request_contact: true }], [{ text: t(locale, 'btn_cancel') }]], resize_keyboard: true, one_time_keyboard: true },
  });
}

/** phx */
export async function onPhoneClear(q, locale) {
  const r = await idCall('phone', { user: tgUser(q.from), action: 'clear' });
  if (!r.ok) {
    await answer(q, errorText(locale, r.error));
    return null;
  }
  await answer(q, t(locale, 'phone_cleared'));
  return showAccount(q.from, locale);
}

/** A shared contact: only the sender's own number counts. */
export async function onContact(message, locale) {
  const { contact, from, chat } = message;
  await drop(chat.id, message.message_id);
  const done = (text) => showScreen(chat.id, { text, reply_markup: mainKeyboard(locale) });
  if (!contact || contact.user_id !== from.id) return done(t(locale, 'phone_foreign'));
  const phone = String(contact.phone_number ?? '').replace(/[\s()-]/g, '');
  if (!PHONE.test(phone)) return done(t(locale, 'err_generic'));
  const r = await idCall('phone', { user: tgUser(from), action: 'set', phone });
  if (!r.ok) return done(r.error === 'not_linked' ? t(locale, 'not_linked') : errorText(locale, r.error));
  await bump('phones');
  return done(t(locale, 'phone_done'));
}

/** The 🔑 button's "Cancel" under the phone prompt just restores the main keyboard. */
export const cancelPhone = async (message, locale) =>
  showScreen(message.chat.id, { text: t(locale, 'toast_ok'), reply_markup: mainKeyboard(locale) });
