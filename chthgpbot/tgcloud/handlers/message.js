// handlers/message.js — the private chat (buttons, rules deep link, tips) and groups and
// supergroups (commands for every module, the quiet filters, newcomers), after the hub's
// signed bot-to-bot commands.

import { hubCommand } from '../lib/hub_command.js';
import { claim, handlers } from '../lib/hub_admin.js';
import { reportError, reportStart } from '../lib/report.js';
import { runDue } from '../lib/tick.js';
import { onGroup } from '../lib/group.js';
import { onPrivate } from '../lib/private.js';

export default async function (message) {
  // Must run before anything else so a hub message is never treated as chatter; it also
  // ignores every other bot.
  if (await hubCommand(message, handlers, claim)) return;
  if (message.from?.is_bot) return;
  await reportStart(message);
  // tgcloud has no cron: any update sends the reminders, unlocks and gate deadlines that are due.
  await runDue().catch((e) => console.warn('due work failed', e.message));
  try {
    if (message.chat.type === 'private') return await onPrivate(message);
    if (message.chat.type === 'group' || message.chat.type === 'supergroup') return await onGroup(message);
  } catch (e) {
    console.error('message failed', e);
    await reportError('message', e);
  }
  return null;
}
