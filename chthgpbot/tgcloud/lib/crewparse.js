// Reading the arguments of the small commands: /poll, /event, /remind, /birthday.
// Pure module; errors are { error: { code, vars? } } with the code of a strings.js `err_<code>`.

import { clip } from './util.js';
import { parseDate, parseWhen } from './when.js';

export const POLL_QUESTION_MAX = 300;
export const POLL_OPTION_MAX = 100;
export const POLL_OPTIONS_MAX = 10;
export const EVENT_TITLE_MAX = 100;
export const EVENT_WHEN_MAX = 60;
export const REMINDER_TEXT_MAX = 300;

/**
 * /poll Where to eat? | Pizza | Sushi | Tacos      (or one option per line)
 * /poll Pizza tonight?                              (no options: Yes / No / Maybe)
 * Flags anywhere on the first line: --multi (several answers), --anon (anonymous votes).
 * → { question, options, multi, anonymous, yesNo } or { error }
 */
export function parsePoll(args) {
  let text = String(args ?? '');
  let multi = false;
  let anonymous = false;
  text = text.replace(/(^|\s)--(multi|anon)(?=\s|$)/gi, (_, sp, flag) => {
    if (flag.toLowerCase() === 'multi') multi = true; else anonymous = true;
    return sp;
  }).trim();
  if (!text) return { error: { code: 'poll_usage' } };
  const parts = (text.includes('|') ? text.split('|') : text.split('\n')).map((p) => p.trim()).filter(Boolean);
  const question = parts[0];
  const options = parts.slice(1);
  if ([...question].length > POLL_QUESTION_MAX) return { error: { code: 'poll_long', vars: { max: POLL_QUESTION_MAX } } };
  if (!options.length) return { question, options: [], multi: false, anonymous, yesNo: true };
  if (options.length < 2 || options.length > POLL_OPTIONS_MAX) return { error: { code: 'poll_options', vars: { max: POLL_OPTIONS_MAX } } };
  if (options.some((o) => [...o].length > POLL_OPTION_MAX)) return { error: { code: 'poll_long', vars: { max: POLL_OPTION_MAX } } };
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return { error: { code: 'poll_duplicate' } };
  return { question, options, multi, anonymous, yesNo: false };
}

/** /event Pizza night | Friday 8pm   → { title, when } ("when" is free text; may be empty) */
export function parseEvent(args) {
  const [title, ...rest] = String(args ?? '').split('|').map((p) => p.trim());
  if (!title) return { error: { code: 'event_usage' } };
  return { title: clip(title, EVENT_TITLE_MAX), when: clip(rest.join(' | '), EVENT_WHEN_MAX) };
}

/** /remind 2h call mom → { at, text, defaulted } or { error }. `tzMin` is the group's offset. */
export function parseRemind(args, tzMin, nowSec) {
  const tokens = String(args ?? '').split(/\s+/).filter(Boolean);
  if (!tokens.length) return { error: { code: 'remind_usage' } };
  const when = parseWhen(tokens, tzMin, nowSec);
  if (!when) return { error: { code: 'remind_usage' } };
  if (when.error) return { error: { code: when.error === 'past' ? 'remind_past' : 'remind_far' } };
  const text = tokens.slice(when.used).join(' ');
  if (!text) return { error: { code: 'remind_text' } };
  if ([...text].length > REMINDER_TEXT_MAX) return { error: { code: 'remind_long', vars: { max: REMINDER_TEXT_MAX } } };
  return { at: when.at, text, defaulted: when.defaulted };
}

/** /birthday Ann 12-05  (or @ann 12-05) → { name, month, day } or { error } */
export function parseBirthday(args) {
  const tokens = String(args ?? '').split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return { error: { code: 'birthday_usage' } };
  const date = parseDate(tokens.at(-1));
  if (!date) return { error: { code: 'birthday_usage' } };
  const name = tokens.slice(0, -1).join(' ');
  return { name: clip(name, 40), month: date.month, day: date.day };
}
