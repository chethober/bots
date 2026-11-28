// Small helpers for groups with Topics (forums). Admins only; the bot needs the "manage topics" right.

import { api } from 'sdk';
import { clip, esc } from './util.js';
import { guarded } from './modcmds.js';

const TOPIC_NAME_MAX = 128;

async function forumOnly(ctx) {
  if (!(await ctx.needAdmin())) return false;
  if (!ctx.chat.is_forum) {
    await ctx.reply(ctx.t('err_not_forum'));
    return false;
  }
  return true;
}

export async function cmdNewTopic(ctx) {
  if (!(await forumOnly(ctx))) return;
  const name = clip(ctx.args.trim(), TOPIC_NAME_MAX);
  if (!name) return ctx.reply(ctx.t('newtopic_usage'));
  await guarded(ctx, async () => {
    const topic = await api.createForumTopic({ chat_id: ctx.chatId, name });
    await api.sendMessage({ chat_id: ctx.chatId, message_thread_id: topic.message_thread_id, text: ctx.t('topic_created', { name: esc(name) }), parse_mode: 'HTML' });
  });
}

const inTopic = async (ctx) => {
  if (!(await forumOnly(ctx))) return false;
  if (!ctx.threadId) {
    await ctx.reply(ctx.t('err_topic_here'));
    return false;
  }
  return true;
};

export async function cmdCloseTopic(ctx) {
  if (!(await inTopic(ctx))) return;
  await guarded(ctx, async () => {
    await ctx.say(ctx.t('topic_closed'));
    await api.closeForumTopic({ chat_id: ctx.chatId, message_thread_id: ctx.threadId });
  });
}

export async function cmdReopenTopic(ctx) {
  if (!(await inTopic(ctx))) return;
  await guarded(ctx, async () => {
    await api.reopenForumTopic({ chat_id: ctx.chatId, message_thread_id: ctx.threadId });
    await ctx.say(ctx.t('topic_reopened'));
  });
}

export async function cmdRenameTopic(ctx) {
  if (!(await inTopic(ctx))) return;
  const name = clip(ctx.args.trim(), TOPIC_NAME_MAX);
  if (!name) return ctx.reply(ctx.t('renametopic_usage'));
  await guarded(ctx, async () => {
    await api.editForumTopic({ chat_id: ctx.chatId, message_thread_id: ctx.threadId, name });
    await ctx.say(ctx.t('topic_renamed', { name: esc(name) }));
  });
}
