// Small helpers shared by every module.

export const now = () => Math.floor(Date.now() / 1000);

/**
 * Runs a database call the bot can do without; when it fails, logs it and resolves to `fallback`.
 * Sign-in, linking and notifications live in CHTH ID, so a broken tgcloud database (every query
 * failing with "Sqlite error") must never stop the bot from answering.
 */
export async function optionalDb(what, fn, fallback = null) {
  try {
    return await fn();
  } catch (e) {
    console.warn('db unavailable', what, e?.message ?? e);
    return fallback;
  }
}

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** At most `n` characters, with an ellipsis when cut (counted in code points, so emoji aren't split). */
export function clip(s, n) {
  const chars = [...String(s ?? '')];
  return chars.length > n ? `${chars.slice(0, n - 1).join('')}…` : chars.join('');
}

/** What a member is called in a message: their first name (and last), else @username, else their id. */
export function displayName(m) {
  return clip(String(m?.name ?? '').trim() || (m?.username ? `@${m.username}` : String(m?.userId ?? '?')), 24);
}
