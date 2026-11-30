// Small Telegram helpers shared by the callback handlers.

import { api } from 'sdk';

/** Answers a callback query, with a toast when `text` is given. Never throws. */
export const answer = (q, text) =>
  api.answerCallbackQuery({ callback_query_id: q.id, ...(text ? { text: String(text).slice(0, 200) } : {}) }).catch(() => {});

/** Replaces the text of the message a button sits on (and, without `reply_markup`, drops its buttons). */
export const edit = (q, text, reply_markup) => !q.message ? Promise.resolve() :
  api.editMessageText({
    chat_id: q.message.chat.id,
    message_id: q.message.message_id,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...(reply_markup ? { reply_markup } : {}),
  }).catch((e) => console.warn('edit failed', e?.description ?? e?.message));

export const editCard = (q, card) => edit(q, card.text, card.reply_markup);

/** Only the buttons. */
export const editButtons = (q, reply_markup) => !q.message ? Promise.resolve() :
  api.editMessageReplyMarkup({ chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup }).catch(() => {});
