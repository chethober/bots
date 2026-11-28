// handlers/edited_message.js — a message edited to add a link, a forward-like text or media is
// held to the same policy as a new one.

import { onEditedGroup } from '../lib/group.js';

export default async function (message) {
  if (message.from?.is_bot) return;
  if (message.chat.type === 'group' || message.chat.type === 'supergroup') {
    await onEditedGroup(message).catch((e) => console.warn('edited message failed', e.message));
  }
}
