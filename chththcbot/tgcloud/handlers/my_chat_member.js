// handlers/my_chat_member.js — a person blocked or unblocked the bot in their private chat.
// CHTH ID is told so it stops asking for messages to someone who can't receive them.

import { idCall } from '../lib/id_client.js';
import { reportChatMember } from '../lib/report.js';
import { setBlocked } from '../lib/stats.js';

export default async function (update) {
  await reportChatMember(update);
  if (update.chat?.type !== 'private') return;
  const status = update.new_chat_member?.status;
  if (status !== 'kicked' && status !== 'member') return;
  const blocked = status === 'kicked';
  await setBlocked(update.chat.id, blocked).catch(() => {});
  await idCall('reach', { user: { id: update.chat.id }, blocked }).catch(() => {});
}
