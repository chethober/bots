// handlers/my_chat_member.js — the bot was added to or removed from a chat. Adding it creates
// the group's settings and says hello; removing it parks them (nothing is deleted).

import { api } from 'sdk';
import { ensurePool, updatePool } from '../lib/ledger.js';
import { normalizeLocale } from '../lib/i18n.js';
import { reportChatMember } from '../lib/report.js';
import { t } from '../lib/strings.js';

export default async function (update) {
  await reportChatMember(update);
  const { chat } = update;
  if (chat.type !== 'group' && chat.type !== 'supergroup') return;
  const status = update.new_chat_member?.status;
  const wasOut = ['left', 'kicked', undefined].includes(update.old_chat_member?.status);
  const joined = wasOut && (status === 'administrator' || status === 'member');
  const gone = status === 'left' || status === 'kicked';
  if (gone) {
    await updatePool(chat.id, { active: 0 }).catch(() => {});
    return;
  }
  if (!joined) return;
  const locale = normalizeLocale(update.from?.language_code);
  const pool = await ensurePool(chat, { by: update.from?.id ?? null, locale });
  await api.sendMessage({ chat_id: chat.id, text: t(pool.locale, 'group_welcome'), parse_mode: 'HTML' })
    .catch((e) => console.warn('cannot greet', chat.id, e.description));
}
