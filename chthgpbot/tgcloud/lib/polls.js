// Polls and decisions with Telegram's own polls: /poll Where to eat? | Pizza | Sushi, or just a
// question for Yes / No / Maybe. Votes are public by default (a group decides together); --anon
// hides them, --multi allows several answers. /closepoll (reply to the poll) stops it and shows
// the result.

import { api } from 'sdk';
import { parsePoll } from './crewparse.js';
import { getSetting, saveSetting } from './settings.js';
import { esc } from './util.js';

export async function cmdPoll(ctx) {
  const p = parsePoll(ctx.args);
  if (p.error) return ctx.reply(ctx.t(`err_${p.error.code}`, p.error.vars));
  const options = p.yesNo ? [ctx.t('poll_yes'), ctx.t('poll_no'), ctx.t('poll_maybe')] : p.options;
  const sent = await api.sendPoll({
    chat_id: ctx.chatId, message_thread_id: ctx.threadId || undefined, question: p.question,
    options: options.map((text) => ({ text })), is_anonymous: p.anonymous, allows_multiple_answers: p.multi,
  });
  await saveSetting(`poll:${ctx.chatId}:${sent.message_id}`, String(ctx.actor().id));
}

export async function cmdClosePoll(ctx) {
  const poll = ctx.message.reply_to_message?.poll;
  if (!poll) return ctx.reply(ctx.t('closepoll_usage'));
  const msgId = ctx.message.reply_to_message.message_id;
  const owner = await getSetting(`poll:${ctx.chatId}:${msgId}`);
  if (owner == null) return ctx.reply(ctx.t('closepoll_not_mine'));
  if (Number(owner) !== ctx.actor().id && !(await ctx.isAdmin())) return ctx.reply(ctx.t('err_poll_owner'));
  const result = await api.stopPoll({ chat_id: ctx.chatId, message_id: msgId }).catch(() => null);
  if (!result) return ctx.reply(ctx.t('closepoll_already'));
  const top = Math.max(0, ...result.options.map((o) => o.voter_count));
  const lines = result.options.map((o) => `${top > 0 && o.voter_count === top ? '🏆' : '▫️'} ${esc(o.text)} · ${o.voter_count}`);
  await ctx.reply(`${ctx.t('closepoll_result', { question: esc(result.question) })}\n${lines.join('\n')}`);
}
