// 🔔 Notifications: one row per channel CHTH ID knows for this person, each a toggle. Nothing is
// on until they turn it on, and nothing can be turned on before Telegram is linked to an account.
//
// Callback data: notif (open)  nt:<scope>:<0|1> (set)  nm (mute everything)
//                mute:<scope> / unmute:<scope> (the buttons under each notification)

import { ID_WEB_URL, MAX_ROWS } from './config.js';
import { idCall, tgUser } from './id_client.js';
import { muteRow, mutedMarkup } from './notify.js';
import { isScope, scopeLabel } from './scopes.js';
import { showScreen } from './screen.js';
import { bump } from './stats.js';
import { t } from './strings.js';
import { errorText } from './auth.js';
import { answer, editButtons, editCard } from './ui.js';

const signInRow = (locale) => [{ text: t(locale, 'btn_sign_in'), url: ID_WEB_URL }];

/** The screen: { text, reply_markup }. */
export async function prefsCard(from, locale) {
  const head = t(locale, 'notif_title');
  const r = await idCall('prefs', { user: tgUser(from) });
  if (!r.ok) return { text: `${head}\n\n${errorText(locale, r.error)}` };
  if (!r.linked) return { text: `${head}\n\n${t(locale, 'notif_unlinked')}`, reply_markup: { inline_keyboard: [signInRow(locale)] } };
  const items = (Array.isArray(r.items) ? r.items : []).filter((i) => isScope(i?.scope)).slice(0, MAX_ROWS);
  if (!items.length) return { text: `${head}\n\n${t(locale, 'notif_empty')}` };
  const rows = items.map((i) => {
    const on = Boolean(i.on);
    const label = scopeLabel(locale, i.scope, i.name);
    return [{ text: t(locale, on ? 'row_on' : 'row_off', { label: label }).slice(0, 64), callback_data: `nt:${i.scope}:${on ? 0 : 1}` }];
  });
  if (items.some((i) => i.on)) rows.push([{ text: t(locale, 'btn_mute_all'), callback_data: 'nm' }]);
  return { text: `${head}\n\n${t(locale, 'notif_intro')}`, reply_markup: { inline_keyboard: rows } };
}

export const showPrefs = async (from, locale) => showScreen(from.id, await prefsCard(from, locale));

/** nt:<scope>:<0|1> */
export async function onToggle(q, locale, [scope, to]) {
  if (!isScope(scope) || (to !== '0' && to !== '1')) return answer(q);
  const on = to === '1';
  const r = await idCall('pref.set', { user: tgUser(q.from), scope, on });
  if (!r.ok) {
    await answer(q, r.error === 'not_linked' ? t(locale, 'not_linked') : errorText(locale, r.error));
    return null;
  }
  await bump(on ? 'optins' : 'muted');
  await answer(q, t(locale, on ? 'toast_on' : 'toast_muted', { label: scopeLabel(locale, scope, r.name) }));
  return editCard(q, await prefsCard(q.from, locale));
}

/** nm */
export async function onMuteAll(q, locale) {
  const r = await idCall('mute_all', { user: tgUser(q.from) });
  if (!r.ok) {
    await answer(q, errorText(locale, r.error));
    return null;
  }
  await bump('muted', Math.max(1, Number(r.n) || 0));
  await answer(q, t(locale, 'toast_muted_all'));
  return editCard(q, await prefsCard(q.from, locale));
}

const rowsOf = (q) => q.message?.reply_markup?.inline_keyboard ?? [];

/** mute:<scope>, the button under a notification: off at once, with an Undo. */
export async function onMute(q, locale, [scope]) {
  if (!isScope(scope)) return answer(q);
  const r = await idCall('pref.set', { user: tgUser(q.from), scope, on: false });
  if (!r.ok) {
    await answer(q, errorText(locale, r.error));
    return null;
  }
  await bump('muted');
  await answer(q, t(locale, 'toast_muted', { label: scopeLabel(locale, scope, r.name) }));
  return editButtons(q, mutedMarkup(locale, scope, rowsOf(q)));
}

/** unmute:<scope>, the Undo after a mute. */
export async function onUnmute(q, locale, [scope]) {
  if (!isScope(scope)) return answer(q);
  const r = await idCall('pref.set', { user: tgUser(q.from), scope, on: true });
  if (!r.ok) {
    await answer(q, r.error === 'not_linked' ? t(locale, 'not_linked') : errorText(locale, r.error));
    return null;
  }
  await bump('unmuted');
  await answer(q, t(locale, 'toast_unmuted', { label: scopeLabel(locale, scope, r.name) }));
  const kept = rowsOf(q).map((row) => row.filter((b) => !/^(unmute:|notif$)/.test(b.callback_data ?? ''))).filter((row) => row.length);
  return editButtons(q, { inline_keyboard: [...kept, muteRow(locale, scope, r.name)] });
}
