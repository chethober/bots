// 📱 Devices: the browsers signed in to CHTH through this account, each with a one-tap sign-out,
// and a confirmed "sign out everywhere".
//
// Callback data: dv (list)  rv:<session>  rva (ask)  rvy (confirmed)

import { ID_WEB_URL, MAX_SESSIONS, SESSION_ID } from './config.js';
import { idCall, tgUser } from './id_client.js';
import { errorText } from './auth.js';
import { showScreen } from './screen.js';
import { bump } from './stats.js';
import { t } from './strings.js';
import { answer, edit, editCard } from './ui.js';
import { clip, esc } from './util.js';

export async function devicesCard(from, locale) {
  const head = t(locale, 'devices_title');
  const r = await idCall('sessions', { user: tgUser(from) });
  if (!r.ok) return { text: `${head}\n\n${errorText(locale, r.error)}` };
  if (!r.linked) {
    return { text: `${head}\n\n${t(locale, 'not_linked')}`, reply_markup: { inline_keyboard: [[{ text: t(locale, 'btn_sign_in'), url: ID_WEB_URL }]] } };
  }
  const list = (Array.isArray(r.sessions) ? r.sessions : []).filter((s) => SESSION_ID.test(String(s?.id))).slice(0, MAX_SESSIONS);
  if (!list.length) return { text: `${head}\n\n${t(locale, 'devices_none')}` };
  const lines = list.map((s) => `• ${esc(clip(s.label, 60))}${s.current ? ' ✅' : ''}`).join('\n');
  const rows = list.map((s) => [{ text: `🚪 ${clip(s.label, 40)}`, callback_data: `rv:${s.id}` }]);
  rows.push([{ text: t(locale, 'btn_revoke_all'), callback_data: 'rva' }]);
  return { text: `${head}\n\n${lines}\n\n${t(locale, 'devices_body')}`, reply_markup: { inline_keyboard: rows } };
}

export const showDevices = async (from, locale) => showScreen(from.id, await devicesCard(from, locale));

/** dv */
export async function onList(q, locale) {
  await answer(q);
  return editCard(q, await devicesCard(q.from, locale));
}

/** rv:<session> */
export async function onRevoke(q, locale, [session]) {
  if (!SESSION_ID.test(session ?? '')) return answer(q);
  const r = await idCall('revoke', { user: tgUser(q.from), session });
  if (!r.ok && r.error !== 'not_found') {
    await answer(q, errorText(locale, r.error));
    return null;
  }
  if (r.ok) await bump('revoked');
  await answer(q, t(locale, r.ok ? 'revoked' : 'device_gone'));
  return editCard(q, await devicesCard(q.from, locale));
}

/** rva: ask first. */
export async function onRevokeAsk(q, locale) {
  await answer(q);
  return edit(q, t(locale, 'revoke_all_ask'), {
    inline_keyboard: [[
      { text: t(locale, 'btn_yes_all'), callback_data: 'rvy' },
      { text: t(locale, 'btn_cancel'), callback_data: 'dv' },
    ]],
  });
}

/** rvy */
export async function onRevokeAll(q, locale) {
  const r = await idCall('revoke_all', { user: tgUser(q.from) });
  if (!r.ok) {
    await answer(q, errorText(locale, r.error));
    return null;
  }
  const n = Math.max(0, Number(r.n) || 0);
  await bump('revoked', Math.max(1, n));
  await answer(q);
  return edit(q, t(locale, 'revoked_all', { n }));
}
