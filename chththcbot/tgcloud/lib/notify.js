// The messages this bot sends on behalf of the CHTH products, and the 1-tap Mute under each.
//
// Consent lives in CHTH ID: it only asks for a message once the person linked Telegram and turned
// that channel on (every channel starts off). The bot adds the other half of the rule: every
// message carries a Mute button, and a mute is sent straight to CHTH ID. The default way a
// message gets here is CHTH ID calling sendMessage itself with the same layout (callback data
// `mute:<scope>`), so these templates are also the reference for it; the pull path (lib/outbox.js)
// and the hub's `notifytest` use deliver() below.
//
// A job is { to, type, scope, data }: `type` picks the template, `scope` the Mute target, `data`
// the fields below (every string is escaped here; urls must be https).

import { api, BotApiError } from 'sdk';
import { localeFor } from './i18n.js';
import { isScope, muteLabel, scopeKind } from './scopes.js';
import { bump, setBlocked } from './stats.js';
import { t } from './strings.js';
import { clip, esc } from './util.js';

const S = (en, fa, ar, ru, es) => ({ en, fa, ar, ru, es });

const TEXT = {
  order_paid: S(
    '🛍 Payment received for order <b>{order}</b>{total}. Thank you!',
    '🛍 پرداخت سفارش <b>{order}</b>{total} دریافت شد. ممنون!',
    '🛍 تم استلام الدفع للطلب <b>{order}</b>{total}. شكرًا!',
    '🛍 Оплата заказа <b>{order}</b>{total} получена. Спасибо!',
    '🛍 Pago recibido del pedido <b>{order}</b>{total}. ¡Gracias!',
  ),
  order_status: S(
    '📦 Order <b>{order}</b>: {status}',
    '📦 سفارش <b>{order}</b>: {status}',
    '📦 الطلب <b>{order}</b>: {status}',
    '📦 Заказ <b>{order}</b>: {status}',
    '📦 Pedido <b>{order}</b>: {status}',
  ),
  seller_sale: S(
    '💸 New sale: <b>{item}</b>{qty}{amount}',
    '💸 فروش جدید: <b>{item}</b>{qty}{amount}',
    '💸 عملية بيع جديدة: <b>{item}</b>{qty}{amount}',
    '💸 Новая продажа: <b>{item}</b>{qty}{amount}',
    '💸 Nueva venta: <b>{item}</b>{qty}{amount}',
  ),
  payout_sent: S(
    '✅ Payout sent: <b>{amount}</b>{dest}',
    '✅ پرداخت ارسال شد: <b>{amount}</b>{dest}',
    '✅ تم إرسال الدفعة: <b>{amount}</b>{dest}',
    '✅ Выплата отправлена: <b>{amount}</b>{dest}',
    '✅ Pago enviado: <b>{amount}</b>{dest}',
  ),
  workout: S(
    '🏋️ Time to train!{routine}',
    '🏋️ وقت تمرینه!{routine}',
    '🏋️ حان وقت التمرين!{routine}',
    '🏋️ Пора тренироваться!{routine}',
    '🏋️ ¡Hora de entrenar!{routine}',
  ),
  cafe_order: S(
    '☕ <b>{cafe}</b> · order <b>{order}</b>: {status}',
    '☕ <b>{cafe}</b> · سفارش <b>{order}</b>: {status}',
    '☕ <b>{cafe}</b> · الطلب <b>{order}</b>: {status}',
    '☕ <b>{cafe}</b> · заказ <b>{order}</b>: {status}',
    '☕ <b>{cafe}</b> · pedido <b>{order}</b>: {status}',
  ),
  cafe_booking: S(
    '📅 <b>{cafe}</b> · {event}: {status}',
    '📅 <b>{cafe}</b> · {event}: {status}',
    '📅 <b>{cafe}</b> · {event}: {status}',
    '📅 <b>{cafe}</b> · {event}: {status}',
    '📅 <b>{cafe}</b> · {event}: {status}',
  ),
  cafe_promo: S(
    '🎁 <b>{cafe}</b>: {title}{discount}',
    '🎁 <b>{cafe}</b>: {title}{discount}',
    '🎁 <b>{cafe}</b>: {title}{discount}',
    '🎁 <b>{cafe}</b>: {title}{discount}',
    '🎁 <b>{cafe}</b>: {title}{discount}',
  ),
  new_device: S(
    '🛡 New sign-in to CHTH from {device}{country}. If this wasn\'t you, sign it out now.',
    '🛡 ورود جدید به CHTH از {device}{country}. اگه خودت نبودی همین الان خارجش کن.',
    '🛡 تسجيل دخول جديد إلى CHTH من {device}{country}. إذا لم تكن أنت فأنهِ الجلسة الآن.',
    '🛡 Новый вход в CHTH с {device}{country}. Если это были не вы, завершите сеанс сейчас.',
    '🛡 Nuevo inicio de sesión en CHTH desde {device}{country}. Si no fuiste tú, ciérralo ahora.',
  ),
  test: S(
    '🔔 Test message from CHTH. Notifications work. Mute it below if you like.',
    '🔔 پیام آزمایشی از CHTH. اعلان‌ها کار می‌کنن. اگه خواستی پایین بی‌صداش کن.',
    '🔔 رسالة تجريبية من CHTH. الإشعارات تعمل. يمكنك كتمها بالأسفل.',
    '🔔 Тестовое сообщение от CHTH. Уведомления работают. Можно отключить кнопкой ниже.',
    '🔔 Mensaje de prueba de CHTH. Las notificaciones funcionan. Puedes silenciarlas abajo.',
  ),
  b_order: S('📦 View order', '📦 مشاهدهٔ سفارش', '📦 عرض الطلب', '📦 Открыть заказ', '📦 Ver pedido'),
  b_workout: S('🏋️ Log workout', '🏋️ ثبت تمرین', '🏋️ تسجيل التمرين', '🏋️ Записать тренировку', '🏋️ Registrar entreno'),
  b_open: S('Open', 'باز کردن', 'فتح', 'Открыть', 'Abrir'),
  b_signout: S('🚪 Sign out that device', '🚪 خارج کردن اون دستگاه', '🚪 إنهاء جلسة ذلك الجهاز', '🚪 Выйти с этого устройства', '🚪 Cerrar esa sesión'),
  b_me: S('✅ It was me', '✅ خودم بودم', '✅ كنت أنا', '✅ Это был я', '✅ Fui yo'),
};

const STATUS = {
  processing: S('being prepared', 'در حال آماده‌سازی', 'قيد التجهيز', 'готовится', 'en preparación'),
  shipped: S('shipped', 'ارسال شد', 'تم الشحن', 'отправлен', 'enviado'),
  delivered: S('delivered', 'تحویل داده شد', 'تم التسليم', 'доставлен', 'entregado'),
  cancelled: S('cancelled', 'لغو شد', 'أُلغي', 'отменён', 'cancelado'),
  confirmed: S('confirmed', 'تأیید شد', 'تم التأكيد', 'подтверждён', 'confirmado'),
  declined: S('declined', 'رد شد', 'مرفوض', 'отклонён', 'rechazado'),
  preparing: S('preparing ☕', 'در حال آماده شدن ☕', 'قيد التحضير ☕', 'готовится ☕', 'preparándose ☕'),
  ready: S('ready for pickup! 🎉', 'آماده تحویله! 🎉', 'جاهز للاستلام! 🎉', 'готов к выдаче! 🎉', '¡listo para recoger! 🎉'),
  completed: S('completed ✅', 'تمام شد ✅', 'اكتمل ✅', 'выполнен ✅', 'completado ✅'),
};

const tr = (locale, key, vars = {}) => (TEXT[key][locale] ?? TEXT[key].en).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const field = (v, n = 80) => esc(clip(String(v ?? '').replace(/\s+/g, ' ').trim(), n));
const opt = (v, n, prefix = ' · ') => (v == null || v === '' ? '' : `${prefix}${field(v, n)}`);
const statusOf = (locale, code) => {
  const s = STATUS[String(code ?? '').toLowerCase()];
  return s ? (s[locale] ?? s.en) : field(code, 40);
};

/** An https url as a button target, or null. No URL global here, so a strict pattern instead. */
export const safeUrl = (u) => (typeof u === 'string' && u.length <= 512 && /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{2,5})?(\/[^\s<>"']*)?$/i.test(u) ? u : null);

const link = (locale, labelKey, url) => {
  const u = safeUrl(url);
  return u ? [[{ text: tr(locale, labelKey), url: u }]] : [];
};

// type → { kinds: the scope kinds it may be sent under, build(locale, data) → { text, rows } }.
export const TYPES = {
  'shop.order_paid': {
    kinds: ['shop_buyer'],
    build: (l, d) => ({ text: tr(l, 'order_paid', { order: field(d.order, 24), total: d.total == null || d.total === '' ? '' : ` (${field(d.total, 24)})` }), rows: link(l, 'b_order', d.url) }),
  },
  'shop.order_status': {
    kinds: ['shop_buyer'],
    build: (l, d) => ({ text: tr(l, 'order_status', { order: field(d.order, 24), status: statusOf(l, d.status) }), rows: link(l, 'b_order', d.url) }),
  },
  'shop.seller_sale': {
    kinds: ['shop_seller'],
    build: (l, d) => ({ text: tr(l, 'seller_sale', { item: field(d.item, 60), qty: d.qty > 1 ? ` × ${Number(d.qty) | 0}` : '', amount: opt(d.amount, 24) }), rows: link(l, 'b_open', d.url) }),
  },
  'shop.payout_sent': {
    kinds: ['shop_seller'],
    build: (l, d) => ({ text: tr(l, 'payout_sent', { amount: field(d.amount, 24), dest: opt(d.dest, 40, ' → ') }), rows: link(l, 'b_open', d.url) }),
  },
  'gym.workout_reminder': {
    kinds: ['gym'],
    build: (l, d) => ({ text: tr(l, 'workout', { routine: opt(d.routine, 40, ' ') }), rows: link(l, 'b_workout', d.url) }),
  },
  'cafe.order_status': {
    kinds: ['cafetx', 'ordtrack'],
    build: (l, d) => ({ text: tr(l, 'cafe_order', { cafe: field(d.cafe, 40), order: field(d.order, 24), status: statusOf(l, d.status) }), rows: link(l, 'b_order', d.url) }),
  },
  'cafe.booking_status': {
    kinds: ['cafetx'],
    build: (l, d) => ({ text: tr(l, 'cafe_booking', { cafe: field(d.cafe, 40), event: field(d.event, 60), status: statusOf(l, d.status) }), rows: link(l, 'b_open', d.url) }),
  },
  'cafe.promotion': {
    kinds: ['cafepromo'],
    build: (l, d) => ({ text: tr(l, 'cafe_promo', { cafe: field(d.cafe, 40), title: field(d.title, 120), discount: opt(d.discount, 24) }), rows: link(l, 'b_open', d.url) }),
  },
  'auth.new_device': {
    kinds: ['security'],
    build: (l, d) => ({
      text: tr(l, 'new_device', { device: field(d.device, 60), country: opt(d.country, 40, ' · ') }),
      rows: [[
        ...(typeof d.session === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(d.session) ? [{ text: tr(l, 'b_signout'), callback_data: `rv:${d.session}` }] : []),
        { text: tr(l, 'b_me'), callback_data: 'ok' },
      ]],
    }),
  },
  'test': {
    kinds: ['security', 'shop_buyer', 'shop_seller', 'gym', 'cafetx', 'cafepromo', 'ordtrack'],
    build: (l) => ({ text: tr(l, 'test'), rows: [] }),
  },
};

/** The Mute row every notification ends with. */
export const muteRow = (locale, scope, name) => [{ text: t(locale, 'btn_mute', { label: muteLabel(locale, scope, name) }).slice(0, 64), callback_data: `mute:${scope}` }];

/** What a muted notification's buttons become: its own rows without Mute, then Undo and ⚙️. */
export function mutedMarkup(locale, scope, rows = []) {
  const kept = rows.map((r) => r.filter((b) => !String(b.callback_data ?? '').startsWith('mute:'))).filter((r) => r.length);
  return {
    inline_keyboard: [
      ...kept,
      [{ text: t(locale, 'btn_undo'), callback_data: `unmute:${scope}` }, { text: t(locale, 'btn_notifications'), callback_data: 'notif' }],
    ],
  };
}

/** The message for a job: { text, reply_markup }, or null when the job is malformed. */
export function render(locale, job) {
  const type = TYPES[job?.type];
  if (!type || !isScope(job.scope) || !type.kinds.includes(scopeKind(job.scope))) return null;
  const data = job.data && typeof job.data === 'object' ? job.data : {};
  const { text, rows } = type.build(locale, data);
  const name = data.cafe ?? data.name ?? '';
  return { text, reply_markup: { inline_keyboard: [...rows, muteRow(locale, job.scope, name)] } };
}

/**
 * Sends one notification. → { ok: true } | { ok: false, error: 'invalid' | 'blocked' | 'failed' }.
 * A person who blocked the bot is remembered so CHTH ID can stop asking (see docs/id-interface.md).
 */
export async function deliver(job) {
  const to = Number(job?.to);
  if (!Number.isSafeInteger(to) || to <= 0) return { ok: false, error: 'invalid' };
  const locale = await localeFor({ id: to, language_code: job.lang });
  const msg = render(locale, job);
  if (!msg) return { ok: false, error: 'invalid' };
  try {
    await api.sendMessage({ chat_id: to, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...msg });
    await bump('delivered');
    return { ok: true };
  } catch (e) {
    if (e instanceof BotApiError && (e.code === 403 || /blocked|deactivated|chat not found/i.test(e.description ?? ''))) {
      await setBlocked(to, true).catch(() => {});
      await bump('blocked');
      return { ok: false, error: 'blocked' };
    }
    console.warn('notify failed', job.type, e?.description ?? e?.message ?? e);
    await bump('failed');
    return { ok: false, error: 'failed' };
  }
}
