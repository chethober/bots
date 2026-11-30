// Notification scopes: opaque names from CHTH ID, with a label for each kind.
//   shop_buyer  shop_seller  gym  security          (first-party products)
//   cafetx_<ref>   cafepromo_<ref>   ord_<ref>       (a café's order status, its offers, one guest order)

import { SCOPE } from './config.js';
import { t } from './strings.js';
import { clip } from './util.js';

export const isScope = (s) => typeof s === 'string' && SCOPE.test(s);

export function scopeKind(scope) {
  if (scope === 'shop_buyer' || scope === 'shop_seller' || scope === 'gym' || scope === 'security') return scope;
  if (scope.startsWith('cafetx_')) return 'cafetx';
  if (scope.startsWith('cafepromo_')) return 'cafepromo';
  if (scope.startsWith('ord_')) return 'ordtrack';
  return 'generic';
}

// Labels go into buttons and toasts, which are plain text: no HTML escaping here.
const name = (n) => clip(String(n ?? '').replace(/\s+/g, ' ').trim(), 32);

/** The row label in 🔔 Notifications, e.g. "☕ Laleh: order status". */
export const scopeLabel = (locale, scope, n) => t(locale, `scope_${scopeKind(scope)}`, { name: name(n) });

/** The words after "🔕 Mute" on a notification's button, e.g. "Laleh offers". */
export const muteLabel = (locale, scope, n) => t(locale, `m_${scopeKind(scope)}`, { name: name(n) });
