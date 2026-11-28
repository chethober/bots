// Clean chat for the private chat: the user's button taps are deleted, and
// each chat keeps at most two bot messages around —
//   home   — the welcome text carrying the reply keyboard (replaced on /start
//            and on a language change);
//   screen — whatever a button opened last (language picker, source link…),
//            deleted as soon as the next one opens.
// The ids are kept in the settings table under `home:<chatId>` / `screen:<chatId>`.

import { api } from 'sdk';
import { getSetting, saveSetting } from './settings.js';
import { sendWidgetCard } from './widgets/index.js';

export function drop(chatId, messageId) {
  if (!messageId) return Promise.resolve();
  return api.deleteMessage({ chat_id: chatId, message_id: Number(messageId) }).catch(() => {});
}

// Send `params` as the chat's new `slot` message, then delete the one it replaces
// (sent first, so the reply keyboard never blinks away).
async function replace(slot, chatId, send) {
  const key = `${slot}:${chatId}`;
  const prev = await getSetting(key);
  const sent = await send();
  await saveSetting(key, String(sent.message_id));
  await drop(chatId, prev);
  return sent;
}

const sendText = (chatId, params) => () =>
  api.sendMessage({ chat_id: chatId, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...params });

export const showScreen = (chatId, params) => replace('screen', chatId, sendText(chatId, params));

// A card { text, parse_mode, reply_markup, keyboard?, widget? }: its widget when it has one (the
// private chat; lib/widgets), else, or when the widget can't be sent, its text. Either way it
// replaces the open screen.
export const showCard = (chatId, card) => replace('screen', chatId, async () =>
  (card.widget && await sendWidgetCard(chatId, card)) || sendText(chatId, {
    text: card.text, parse_mode: card.parse_mode, ...(card.reply_markup && { reply_markup: card.reply_markup }),
  })());

// A new home message also clears the open screen.
export async function showHome(chatId, params) {
  const sent = await replace('home', chatId, sendText(chatId, params));
  await closeScreen(chatId);
  return sent;
}

export async function closeScreen(chatId) {
  const key = `screen:${chatId}`;
  const prev = await getSetting(key);
  if (!prev) return;
  await saveSetting(key, '');
  await drop(chatId, prev);
}
