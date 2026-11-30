// Calls from this bot to CHTH ID (id.chth.wtf, the chth-id Worker in chethober/chth.hub), signed
// like every CHTH product call: source `chththcbot`, an HMAC of the timestamp, method, path and
// body made with ID_SECRET (see chth_hub.js). Paths are /internal/bot/<name>; docs/id-interface.md
// lists every call, its body and its answer.
//
// idCall never throws. It resolves to the JSON body of the answer, or { ok: false, error } where
// error is 'unavailable' (not configured, down, or an unreadable answer) or what CHTH ID said
// ('not_found', 'expired', 'consumed', 'denied', 'rate_limited', 'not_linked', …).

import { fetch } from 'sdk';
import { signedHeaders } from './chth_hub.js';
import { ID_SECRET, ID_URL } from './id_secrets.js';

export const SOURCE = 'chththcbot';
export const idEnabled = () => Boolean(ID_SECRET && ID_URL);

/** The Telegram user as CHTH ID needs to see it (never a phone number or a photo). */
export function tgUser(from) {
  return {
    id: from.id,
    ...(from.username ? { username: from.username } : {}),
    ...(from.first_name ? { first_name: from.first_name } : {}),
    ...(from.last_name ? { last_name: from.last_name } : {}),
    ...(from.language_code ? { language_code: from.language_code } : {}),
  };
}

export async function idCall(name, payload = {}) {
  if (!idEnabled()) return { ok: false, error: 'unavailable' };
  const url = `${ID_URL.replace(/\/$/, '')}/internal/bot/${name}`;
  const body = JSON.stringify(payload);
  try {
    const res = await fetch(url, { method: 'POST', headers: await signedHeaders({ source: SOURCE, secret: ID_SECRET, url, body }), body });
    const data = await res.json().catch(() => null);
    if (data && typeof data === 'object') return res.ok ? { ok: true, ...data } : { ...data, ok: false, error: data.error ?? 'unavailable' };
    return { ok: false, error: res.status === 429 ? 'rate_limited' : 'unavailable' };
  } catch (e) {
    console.warn('chth id: call failed', name, e?.message ?? e);
    return { ok: false, error: 'unavailable' };
  }
}
