// Deep links and the approve / link / merge / opt-in cards. Every decision is made by a tap on a
// button and sent to CHTH ID (id.chth.wtf), which owns the requests and checks them again: a
// token is single-use, expires, and must belong to the person who taps.
//
//   /start login_<id>   approve a browser sign-in (shows the match code)
//   /start link_<id>    confirm linking this Telegram to a Google-first account
//   /start merge_<id>   confirm combining two accounts
//   /start optin_<id>   choose a café's notifications (both start off)
//   /start ord_<id>     follow one guest order
//
// Callback data: ap:<login|link|merge>:<y|n>:<token>  ot:<bits>:<token>  os:<bits>:<token>
//                or:<s|o>:<token>     (bits = order status then offers, e.g. 10)

import { START_PARAM } from './config.js';
import { idCall, tgUser } from './id_client.js';
import { showScreen } from './screen.js';
import { bump } from './stats.js';
import { t } from './strings.js';
import { answer, edit, editButtons } from './ui.js';
import { clip, esc } from './util.js';
import { report } from './report.js';

const ERRORS = { not_found: 'err_not_found', expired: 'err_expired', consumed: 'err_consumed', denied: 'err_denied', rate_limited: 'err_rate', unavailable: 'unavailable' };
export const errorText = (locale, error) => t(locale, ERRORS[error] ?? 'err_generic');

const TOKEN = /^[A-Za-z0-9_-]{6,52}$/;
const KINDS = new Set(['login', 'link', 'merge']);

/** `login_abc123` → { kind: 'login', token: 'abc123' }, or null. */
export function parseStart(arg) {
  const m = START_PARAM.exec(String(arg ?? ''));
  return m ? { kind: m[1], token: m[2] } : null;
}

const bit = (v) => (v ? 1 : 0);
const lines = (list, max) => (Array.isArray(list) ? list.slice(0, max).map((x) => `• ${esc(clip(x, 60))}`).join('\n') : '');

function loginView(locale, token, r) {
  const badge = r.verified ? `${t(locale, 'verified_cafe')}${r.cafe ? ` · ${esc(clip(r.cafe, 40))}` : ''}\n` : '';
  const device = r.device ? `📱 ${esc(clip(r.device, 60))}\n` : '';
  return {
    text: `${t(locale, 'login_title', { host: esc(clip(r.host, 60)) })}\n${badge}\n${t(locale, 'login_body', { code: esc(clip(r.code, 8)), device })}`,
    reply_markup: { inline_keyboard: [[
      { text: t(locale, 'btn_approve'), callback_data: `ap:login:y:${token}` },
      { text: t(locale, 'btn_deny'), callback_data: `ap:login:n:${token}` },
    ]] },
  };
}

function linkView(locale, token, r) {
  return {
    text: `${t(locale, 'link_title')}\n\n${t(locale, 'link_body', { account: esc(clip(r.account, 40)), identities: lines(r.identities, 4) })}`,
    reply_markup: { inline_keyboard: [[
      { text: t(locale, 'btn_confirm_link'), callback_data: `ap:link:y:${token}` },
      { text: t(locale, 'btn_cancel'), callback_data: `ap:link:n:${token}` },
    ]] },
  };
}

function mergeView(locale, token, r) {
  return {
    text: `${t(locale, 'merge_title')}\n\n${t(locale, 'merge_body', { into: esc(clip(r.into, 40)), from: esc(clip(r.from, 40)), sites: esc(clip(r.sites, 60)) })}`,
    reply_markup: { inline_keyboard: [[
      { text: t(locale, 'btn_merge'), callback_data: `ap:merge:y:${token}` },
      { text: t(locale, 'btn_cancel'), callback_data: `ap:merge:n:${token}` },
    ]] },
  };
}

/** Both choices start off; a button flips one bit and Save sends the result. */
export function optinMarkup(locale, bits, token) {
  const [tx, promo] = [bit(bits[0] === '1'), bit(bits[1] === '1')];
  const box = (on, key) => `${on ? '☑' : '☐'} ${t(locale, key)}`;
  return { inline_keyboard: [
    [{ text: box(tx, 'optin_tx'), callback_data: `ot:${bit(!tx)}${promo}:${token}` }],
    [{ text: box(promo, 'optin_promo'), callback_data: `ot:${tx}${bit(!promo)}:${token}` }],
    [{ text: t(locale, 'btn_save'), callback_data: `os:${tx}${promo}:${token}` }],
  ] };
}

function optinView(locale, token, r) {
  return {
    text: `${t(locale, 'optin_title', { cafe: esc(clip(r.cafe, 40)) })}\n\n${t(locale, 'optin_body')}`,
    reply_markup: optinMarkup(locale, `${bit(r.tx)}${bit(r.promo)}`, token),
  };
}

function ordView(locale, token, r) {
  const cafe = esc(clip(r.cafe, 40));
  return {
    text: `${t(locale, 'ord_title', { number: esc(clip(r.number, 24)) })}\n\n${t(locale, 'ord_body', { cafe })}`,
    reply_markup: { inline_keyboard: [
      [{ text: t(locale, 'btn_ord_stop'), callback_data: `or:s:${token}` }],
      [{ text: t(locale, 'btn_ord_offers', { cafe }).slice(0, 64), callback_data: `or:o:${token}` }],
    ] },
  };
}

const VIEWS = { login: loginView, link: linkView, merge: mergeView, optin: optinView, ord: ordView };

/** Opens a deep link in the private chat. */
export async function openStart(from, locale, { kind, token }) {
  const r = await idCall('start', { kind, token, user: tgUser(from) });
  if (!r.ok || r.kind !== kind) return showScreen(from.id, { text: errorText(locale, r.ok ? 'not_found' : r.error) });
  await report('deeplink', { kind }, from.id);
  return showScreen(from.id, VIEWS[kind](locale, token, r));
}

/** ap:<kind>:<y|n>:<token> */
export async function onApprove(q, locale, [kind, yn, token]) {
  if (!KINDS.has(kind) || !TOKEN.test(token ?? '')) return answer(q, t(locale, 'err_not_found'));
  const approve = yn === 'y';
  const r = await idCall('approve', { kind, token, approve, user: tgUser(q.from) });
  if (!r.ok) {
    await answer(q, errorText(locale, r.error));
    if (r.error !== 'unavailable' && r.error !== 'rate_limited') await edit(q, errorText(locale, r.error));
    return null;
  }
  await answer(q);
  await bump(approve ? (kind === 'login' ? 'approved' : kind === 'link' ? 'linked' : 'merged') : 'denied');
  const done = {
    login: approve ? t(locale, 'login_done', { host: esc(clip(r.host, 60)) }) : t(locale, 'login_denied'),
    link: approve ? t(locale, 'link_done', { account: esc(clip(r.account, 40)) }) : t(locale, 'link_denied'),
    merge: approve ? t(locale, 'merge_done', { into: esc(clip(r.into, 40)) }) : t(locale, 'link_denied'),
  };
  return edit(q, done[kind]);
}

/** ot:<bits>:<token> flips a box in place. */
export async function onOptinToggle(q, locale, [bits, token]) {
  if (!/^[01]{2}$/.test(bits ?? '') || !TOKEN.test(token ?? '')) return answer(q);
  await answer(q);
  return editButtons(q, optinMarkup(locale, bits, token));
}

/** os:<bits>:<token> sends the choice. Both boxes off is a valid answer: nothing gets turned on. */
export async function onOptinSave(q, locale, [bits, token]) {
  if (!/^[01]{2}$/.test(bits ?? '') || !TOKEN.test(token ?? '')) return answer(q);
  const [tx, promo] = [bits[0] === '1', bits[1] === '1'];
  const r = await idCall('optin', { token, user: tgUser(q.from), tx, promo });
  if (!r.ok) {
    await answer(q, errorText(locale, r.error));
    if (r.error !== 'unavailable' && r.error !== 'rate_limited') await edit(q, errorText(locale, r.error));
    return null;
  }
  await answer(q);
  const on = [r.tx && t(locale, 'flag_tx'), r.promo && t(locale, 'flag_promo')].filter(Boolean);
  if (on.length) await bump('optins');
  return edit(q, t(locale, 'optin_saved', { cafe: esc(clip(r.cafe, 40)), flags: on.length ? on.join(', ') : t(locale, 'flag_none') }));
}

/** or:s:<token> stops one order's updates, or:o:<token> also turns on that café's offers. */
export async function onOrder(q, locale, [action, token]) {
  if ((action !== 's' && action !== 'o') || !TOKEN.test(token ?? '')) return answer(q);
  const r = await idCall('ord', { token, user: tgUser(q.from), action: action === 's' ? 'stop' : 'offers' });
  if (!r.ok) {
    await answer(q, errorText(locale, r.error));
    return null;
  }
  await answer(q);
  if (action === 'o') await bump('optins');
  return edit(q, action === 's' ? t(locale, 'ord_stopped') : t(locale, 'ord_offers_done', { cafe: esc(clip(r.cafe, 40)) }));
}
