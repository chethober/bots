// The settings panel (/settings) and the one-line commands for the same switches: /antilink,
// /antiflood, /antiforward, /media, /cleanup. Admins only.

import { botId, botRights, isAdmin } from './chat.js';
import { MEDIA, MEDIA_KEYS } from './guard.js';
import { updatePool } from './ledger.js';
import { guarded } from './modcmds.js';
import { unlockChat } from './lock.js';
import { clockText, offsetLabel } from './when.js';
import { t } from './strings.js';

export const FLOOD_STEPS = [0, 5, 8, 12];
const MEDIA_ICON = { photo: '🖼', video: '📹', sticker: '🏷', animation: '🎞', voice: '🎙', document: '📄' };

/** The change a switch makes → a pool patch. `key` is wel | gate | link | fwd | flood | track | quiet | m:<media>. */
export function nextSetting(pool, key, value) {
  switch (key) {
    case 'wel': return { welcomeOn: pool.welcomeOn ? 0 : 1 };
    case 'gate': return { joinGate: value != null ? value : (pool.joinGate + 1) % 3 };
    case 'link': return { linkMode: value != null ? value : (pool.linkMode + 1) % 3 };
    case 'fwd': return { fwdMode: value != null ? value : pool.fwdMode ? 0 : 1 };
    case 'flood': return { floodLimit: value != null ? value : FLOOD_STEPS[(FLOOD_STEPS.indexOf(pool.floodLimit) + 1) % FLOOD_STEPS.length] ?? 5 };
    case 'track': return { trackIds: value != null ? value : pool.trackIds ? 0 : 1 };
    case 'quiet': return { quietOn: pool.quietOn ? 0 : 1, quietSkip: 0 };
    default: {
      const bit = MEDIA[key.replace(/^m:/, '')];
      return bit ? { mediaBlock: pool.mediaBlock ^ bit } : null;
    }
  }
}

export async function panelView(pool, locale) {
  const on = (v) => (v ? '✅' : '▫️');
  const tr = (k, v) => t(locale, k, v);
  const rights = await botRights(pool.chatId, await botId());
  const lines = [
    `⚙️ <b>${tr('settings_title')}</b>`,
    rights.admin && rights.canDelete && rights.canRestrict ? tr('settings_bot_ok') : tr('settings_bot_missing'),
    '',
    `${on(pool.welcomeOn)} ${tr('set_welcome')}`,
    `${on(pool.joinGate)} ${tr('set_gate')}: ${tr(`gate_mode_${pool.joinGate}`)}`,
    `${on(pool.linkMode)} ${tr('set_links')}: ${tr(`link_mode_${pool.linkMode}`)}`,
    `${on(pool.fwdMode)} ${tr('set_forwards')}`,
    `${on(pool.floodLimit)} ${tr('set_flood')}: ${pool.floodLimit ? tr('flood_value', { n: pool.floodLimit }) : tr('off')}`,
    `${on(pool.mediaBlock)} ${tr('set_media')}: ${MEDIA_KEYS.filter((k) => pool.mediaBlock & MEDIA[k]).map((k) => MEDIA_ICON[k]).join(' ') || tr('off')}`,
    `${on(pool.quietOn)} ${tr('set_quiet')}: ${pool.quietOn ? `${clockText(pool.quietFrom)}-${clockText(pool.quietTo)} (${offsetLabel(pool.tzMin)})` : tr('off')}`,
    `${on(pool.trackIds)} ${tr('set_track')}`,
    `⚠️ ${tr('set_warns', { limit: pool.warnLimit })}`,
    `📋 ${pool.logChat ? tr(pool.logThread ? 'set_log_topic' : 'set_log_dm') : tr('set_log_off')}`,
  ];
  const b = (text, data) => ({ text, callback_data: `cfg:${data}` });
  const keyboard = [
    [b(`${on(pool.welcomeOn)} 👋`, 'wel'), b(`${on(pool.joinGate)} 🚪`, 'gate'), b(`${on(pool.linkMode)} 🔗`, 'link'), b(`${on(pool.fwdMode)} ↪️`, 'fwd')],
    [b(`${on(pool.floodLimit)} ⏱`, 'flood'), b(`${on(pool.quietOn)} 🌙`, 'quiet'), b(`${on(pool.trackIds)} 🧹`, 'track'), b('🌐', 'lang')],
    MEDIA_KEYS.map((k) => b(`${pool.mediaBlock & MEDIA[k] ? '🚫' : '▫️'} ${MEDIA_ICON[k]}`, `m:${k}`)),
  ];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboard } };
}

export async function cmdSettings(ctx) {
  if (!(await ctx.needAdmin())) return;
  const view = await panelView(ctx.pool, ctx.locale);
  await ctx.say(view.text, { reply_markup: view.reply_markup });
}

/** A button of the panel. → { toast, view } (the panel redrawn) or { lang: true }. */
export async function panelButton(ctx, key) {
  if (!(await isAdmin(ctx.chatId, ctx.from.id))) return { toast: 'toast_admin_only' };
  if (key === 'lang') return { lang: true };
  const patch = nextSetting(ctx.pool, key);
  if (!patch) return { toast: 'toast_gone' };
  let pool = { ...ctx.pool, ...patch };
  await updatePool(ctx.chatId, patch);
  if (key === 'quiet' && !patch.quietOn && ctx.pool.locked && ctx.pool.lockBy === 'quiet') {
    await guarded(ctx, async () => { pool = await unlockChat(pool); });
  }
  return { toast: null, view: await panelView(pool, ctx.locale) };
}

const WORD_MODE = { off: 0, delete: 1, warn: 2 };

/** /antilink off | delete | warn */
export async function cmdAntiLink(ctx) {
  if (!(await ctx.needAdmin())) return;
  const mode = WORD_MODE[ctx.args.trim().toLowerCase()];
  if (mode == null) return ctx.reply(ctx.t('antilink_usage', { mode: ctx.t(`link_mode_${ctx.pool.linkMode}`) }));
  await updatePool(ctx.chatId, { linkMode: mode });
  await ctx.reply(ctx.t('antilink_set', { mode: ctx.t(`link_mode_${mode}`) }));
}

/** /antiflood off | <messages per 10 seconds> */
export async function cmdAntiFlood(ctx) {
  if (!(await ctx.needAdmin())) return;
  const arg = ctx.args.trim().toLowerCase();
  const n = arg === 'off' ? 0 : Number(arg);
  if (!Number.isInteger(n) || n < 0 || (n > 0 && (n < 3 || n > 30))) {
    return ctx.reply(ctx.t('antiflood_usage', { n: ctx.pool.floodLimit || ctx.t('off') }));
  }
  await updatePool(ctx.chatId, { floodLimit: n });
  await ctx.reply(n ? ctx.t('antiflood_set', { n }) : ctx.t('antiflood_off'));
}

/** /antiforward on | off */
export async function cmdAntiForward(ctx) {
  if (!(await ctx.needAdmin())) return;
  const arg = ctx.args.trim().toLowerCase();
  if (arg !== 'on' && arg !== 'off') return ctx.reply(ctx.t('antiforward_usage'));
  await updatePool(ctx.chatId, { fwdMode: arg === 'on' ? 1 : 0 });
  await ctx.reply(ctx.t(arg === 'on' ? 'antiforward_on' : 'antiforward_off'));
}

/** /media (shows the blocked types) · /media sticker off (block) · /media sticker on (allow) · /media all off|on */
export async function cmdMedia(ctx) {
  if (!(await ctx.needAdmin())) return;
  const [kind, state] = ctx.args.trim().toLowerCase().split(/\s+/);
  const blocked = MEDIA_KEYS.filter((k) => ctx.pool.mediaBlock & MEDIA[k]);
  if (!kind) return ctx.reply(ctx.t('media_state', { blocked: blocked.join(', ') || ctx.t('none'), all: MEDIA_KEYS.join(', ') }));
  const keys = kind === 'all' ? MEDIA_KEYS : MEDIA_KEYS.filter((k) => k === kind);
  if (!keys.length || (state !== 'on' && state !== 'off')) return ctx.reply(ctx.t('media_usage', { all: MEDIA_KEYS.join(', ') }));
  let mask = ctx.pool.mediaBlock;
  for (const k of keys) mask = state === 'off' ? mask | MEDIA[k] : mask & ~MEDIA[k];
  await updatePool(ctx.chatId, { mediaBlock: mask });
  await ctx.reply(ctx.t('media_set', { blocked: MEDIA_KEYS.filter((k) => mask & MEDIA[k]).join(', ') || ctx.t('none') }));
}

/** /cleanup on | off: remember message ids for 48 hours so /purge N can find a person's messages. */
export async function cmdCleanup(ctx) {
  if (!(await ctx.needAdmin())) return;
  const arg = ctx.args.trim().toLowerCase();
  if (arg !== 'on' && arg !== 'off') return ctx.reply(ctx.t('cleanup_usage', { state: ctx.t(ctx.pool.trackIds ? 'on' : 'off') }));
  await updatePool(ctx.chatId, { trackIds: arg === 'on' ? 1 : 0 });
  await ctx.reply(ctx.t(arg === 'on' ? 'cleanup_on' : 'cleanup_off'));
}

