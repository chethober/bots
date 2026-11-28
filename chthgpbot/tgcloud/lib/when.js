// Time for reminders: "in 2h", "tomorrow 9:00", "fri 20:30", "2026-12-04 18:00", "12-25",
// and a group's UTC offset. Keywords are English; numbers and dates work in any language.
// Pure module: the caller passes the clock (`nowSec`) and the group's offset in minutes.

export const MIN_AHEAD = 30;                 // seconds: a reminder must be at least this far away
export const MAX_AHEAD = 366 * 86400;        // and no further than a year

const UNIT = { w: 604800, d: 86400, h: 3600, m: 60 };
const WORD = {
  w: 'w', wk: 'w', wks: 'w', week: 'w', weeks: 'w',
  d: 'd', day: 'd', days: 'd',
  h: 'h', hr: 'h', hrs: 'h', hour: 'h', hours: 'h',
  m: 'm', min: 'm', mins: 'm', minute: 'm', minutes: 'm',
};
const DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const two = (n) => String(n).padStart(2, '0');

/** "1h30m", "90m", "2d" → seconds, or null. */
export function parseDuration(token) {
  const s = String(token).toLowerCase();
  if (!/^(\d{1,4}[wdhm])+$/.test(s)) return null;
  let sec = 0;
  for (const [, n, u] of s.matchAll(/(\d{1,4})([wdhm])/g)) sec += Number(n) * UNIT[u];
  return sec > 0 ? sec : null;
}

/** "20:30", "8:30pm", "9am" → minutes after midnight, or null ("20" alone is not a time). */
export function parseClock(token) {
  const m = /^(\d{1,2})(?::(\d{2}))?(am|pm)?$/i.exec(String(token));
  if (!m || (m[2] == null && !m[3])) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
  } else if (h > 23) return null;
  return h * 60 + min;
}

/** "+3:30", "UTC-5", "+0530", "3.5", "UTC" → minutes east of UTC (−840…840), or null. */
export function parseOffset(raw) {
  const text = String(raw).trim().toLowerCase();
  if (text === 'utc' || text === 'gmt' || text === 'z') return 0;
  const s = text.replace(/^(utc|gmt)/, '').replace(/\s/g, '');
  const dec = /^([+-]?)(\d{1,2})\.(\d{1,2})$/.exec(s);
  const clock = /^([+-]?)(\d{1,2})(?::?(\d{2}))?$/.exec(s);
  let sign;
  let min;
  if (dec) {
    sign = dec[1];
    min = Math.round(Number(`${dec[2]}.${dec[3]}`) * 60);
  } else if (clock && Number(clock[3] ?? 0) <= 59) {
    sign = clock[1];
    min = Number(clock[2]) * 60 + Number(clock[3] ?? 0);
  } else return null;
  const signed = sign === '-' ? -min : min;
  return Math.abs(signed) <= 14 * 60 ? signed : null;
}

/** "UTC+3:30" */
export function offsetLabel(tzMin) {
  const a = Math.abs(tzMin);
  return `UTC${tzMin < 0 ? '-' : '+'}${Math.floor(a / 60)}${a % 60 ? `:${two(a % 60)}` : ''}`;
}

const local = (sec, tzMin) => new Date((sec + tzMin * 60) * 1000);

/** "Fri 2026-12-04 20:30" in the group's time. */
export function formatLocal(sec, tzMin) {
  const d = local(sec, tzMin);
  return `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

const atLocal = (y, mo, d, min, tzMin) => Date.UTC(y, mo, d, 0, min) / 1000 - tzMin * 60;

/** Month and day of a unix time in the group's time: { month: 1-12, day }. */
export function monthDay(sec, tzMin) {
  const d = local(sec, tzMin);
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** "12-25" / "25/12" / "2026-12-25" → { y?, month, day } or null. A first number above 12 is the day. */
export function parseDate(token) {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(token);
  const md = /^(\d{1,2})[-/.](\d{1,2})$/.exec(token);
  let y = null, a, b;
  if (iso) [y, a, b] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (md) [a, b] = [Number(md[1]), Number(md[2])];
  else return null;
  let month = a, day = b;
  if (!iso && a > 12 && b <= 12) [month, day] = [b, a];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(y ?? 2024, month - 1, day));
  if (probe.getUTCMonth() !== month - 1) return null; // 31 Apr, 30 Feb
  return { y, month, day };
}

/**
 * Reads a time from the start of `tokens` → { at, used, defaulted } or { error: 'past'|'far' } or
 * null when they don't start with one. `at` is unix seconds; `used` is how many tokens it took;
 * `defaulted` is true when a date had no time of day (09:00 was assumed).
 */
export function parseWhen(tokens, tzMin, nowSec) {
  let i = 0;
  if (String(tokens[0]).toLowerCase() === 'in') i = 1;
  const first = tokens[i];
  if (first == null) return null;

  const dur = parseDuration(first);
  let sec = dur;
  let used = i + 1;
  if (dur == null && /^\d{1,4}$/.test(first) && WORD[String(tokens[i + 1]).toLowerCase()]) {
    sec = Number(first) * UNIT[WORD[tokens[i + 1].toLowerCase()]];
    used = i + 2;
  }
  if (sec != null && sec > 0) return bound({ at: nowSec + sec, used, defaulted: false }, nowSec);
  if (i === 1) return null;

  const word = String(first).toLowerCase();
  const now = local(nowSec, tzMin);
  let y = now.getUTCFullYear(), mo = now.getUTCMonth(), d = now.getUTCDate();
  let kind = null;
  let date = null;
  if (word === 'today' || word === 'tonight') kind = 'today';
  else if (word === 'tomorrow' || word === 'tmrw') kind = 'tomorrow';
  else if (/^(sun|sunday|mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday)$/.test(word)) kind = 'weekday';
  else if ((date = parseDate(word))) kind = 'date';

  const clockAt = (n) => (tokens[n] != null ? parseClock(tokens[n]) : null);
  if (!kind) {
    const c = parseClock(first);
    if (c == null) return null;
    let at = atLocal(y, mo, d, c, tzMin);
    if (at <= nowSec + MIN_AHEAD) at = atLocal(y, mo, d + 1, c, tzMin);
    return bound({ at, used: 1, defaulted: false }, nowSec);
  }
  const c = clockAt(1);
  const minutes = c ?? 9 * 60;
  used = c == null ? 1 : 2;
  let at;
  if (kind === 'today') at = atLocal(y, mo, d, minutes, tzMin);
  else if (kind === 'tomorrow') at = atLocal(y, mo, d + 1, minutes, tzMin);
  else if (kind === 'weekday') {
    const ahead = (DAYS[word.slice(0, 3)] - now.getUTCDay() + 7) % 7;
    at = atLocal(y, mo, d + ahead, minutes, tzMin);
    if (at <= nowSec + MIN_AHEAD) at = atLocal(y, mo, d + ahead + 7, minutes, tzMin);
  } else if (date.y != null) at = atLocal(date.y, date.month - 1, date.day, minutes, tzMin);
  else {
    at = atLocal(y, date.month - 1, date.day, minutes, tzMin);
    if (at <= nowSec + MIN_AHEAD) at = atLocal(y + 1, date.month - 1, date.day, minutes, tzMin);
  }
  return bound({ at, used, defaulted: c == null }, nowSec);
}

function bound(r, nowSec) {
  if (r.at < nowSec + MIN_AHEAD) return { error: 'past' };
  if (r.at > nowSec + MAX_AHEAD) return { error: 'far' };
  return r;
}

/**
 * The next 09:00 (the group's time) on a month and day that is after `afterSec` (a birthday's next
 * reminder). Feb 29 falls on Mar 1 in years without one.
 */
export function nextYearly({ month, day }, tzMin, afterSec, minutes = 9 * 60) {
  let y = local(afterSec, tzMin).getUTCFullYear();
  for (let k = 0; k < 9; k++, y++) {
    const at = atLocal(y, month - 1, day, minutes, tzMin);
    if (at > afterSec) return at;
  }
  return atLocal(y, month - 1, day, minutes, tzMin);
}

/** "in 2h 5m", "in 3d" for a gap in seconds (how far a new reminder is). */
export function untilText(sec) {
  const m = Math.max(1, Math.round(sec / 60));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h${m % 60 ? ` ${m % 60}m` : ''}`;
  return `${Math.round(h / 24)}d`;
}

/** Minutes after midnight in the group's time. */
export const minuteOfDay = (sec, tzMin) => {
  const d = local(sec, tzMin);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

/** "23:00" for minutes after midnight. */
export const clockText = (min) => `${two(Math.floor(min / 60))}:${two(min % 60)}`;

/** Is a minute of the day inside from…to (a window may wrap past midnight; from == to is empty)? */
export const inWindow = (minute, from, to) => (from === to ? false : from < to ? minute >= from && minute < to : minute >= from || minute < to);

/** Seconds from `sec` until the window ends (0 when outside it). */
export function untilWindowEnd(sec, tzMin, from, to) {
  const minute = minuteOfDay(sec, tzMin);
  if (!inWindow(minute, from, to)) return 0;
  const gap = ((to - minute + 1440) % 1440) || 1440;
  return gap * 60 - (sec % 60);
}
