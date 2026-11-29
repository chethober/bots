// handlers/message.js — the private chat (deep links, buttons, commands), after the hub's signed
// bot-to-bot commands. Groups are ignored.

import { hubCommand } from '../lib/hub_command.js';
import { claim, handlers } from '../lib/hub_admin.js';
import { reportError, reportStart } from '../lib/report.js';
import { onPrivate } from '../lib/private.js';

export default async function (message) {
  // Must run before anything else so a hub message is never treated as chatter; it also
  // ignores every other bot.
  if (await hubCommand(message, handlers, claim)) return;
  if (message.from?.is_bot) return;
  await reportStart(message);
  try {
    if (message.chat.type === 'private') return await onPrivate(message);
  } catch (e) {
    console.error('message failed', e);
    await reportError('message', e);
  }
  return null;
}
