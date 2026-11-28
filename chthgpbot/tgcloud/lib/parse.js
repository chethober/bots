// Reading what people type: slash commands, and the arguments of /add, /settle and the custom
// shares reply. Pure module: the people are named by references ({ type, … }) that the caller
// resolves against the pool's members.
//
//   /add 60 Dinner                         → an expense card to pick the split
//   /add 60 Dinner @ann @bob @me           → equal between the three, added at once
//   /add 90 Taxi @ann=30 @bob=60           → exact amounts (one may be left open: it gets the rest)
//   /add 90 Taxi @ann=40% @bob=60%         → percentages
//   /add 90 Taxi @ann=2x @bob=1x           → shares (2 parts to ann, 1 to bob)
//   /add 60 Dinner paid=@bob               → bob paid
//
// Anything that isn't an amount, a mention or paid= is the description, in the order typed.

import { parseAmount } from './money.js';
import { MAX_TITLE } from './config.js';
import { clip } from './util.js';

/** "/add@thisbot 5 x" → { cmd: 'add', args: '5 x' }; a command for another bot → null. */
export function parseCommand(text, botUsername) {
  const m = /^\/([a-z_]+)(?:@(\w+))?(?:\s+([\s\S]*))?$/i.exec(String(text ?? '').trim());
  if (!m || (m[2] && m[2].toLowerCase() !== String(botUsername).toLowerCase())) return null;
  return { cmd: m[1].toLowerCase(), args: (m[3] ?? '').trim() };
}

const MENTION = /^@(?:#(\d+)|(me)|([A-Za-z0-9_]{1,32}))(?:=(\S+))?$/i;
const INDEX = /^#(\d{1,3})(?:=(\S+))?$/;

/** A mention token → { ref, value } | null. `value` is the raw text after "=", if any. */
export function readMention(token) {
  const t = token.replace(/[,;]+$/, '');
  const m = MENTION.exec(t);
  if (m) {
    const ref = m[1] ? { type: 'id', id: Number(m[1]) } : m[2] ? { type: 'me' } : { type: 'user', username: m[3].toLowerCase() };
    return { ref, value: m[4] ?? null };
  }
  const i = INDEX.exec(t);
  return i ? { ref: { type: 'index', n: Number(i[1]) }, value: i[2] ?? null } : null;
}

/** "30" | "40%" | "2x" | "x2" → { kind, value } | null (amounts in minor units, percent in hundredths). */
export function readValue(raw, decimals) {
  const s = String(raw).replace(/[,;]+$/, '');
  const pct = /^(\d+(?:[.,]\d{1,2})?)%$/.exec(s);
  if (pct) {
    const v = parseAmount(pct[1], 2);
    return v && v <= 10000 ? { kind: 'percent', value: v } : null;
  }
  const w = /^(\d{1,3})x$/i.exec(s) ?? /^x(\d{1,3})$/i.exec(s);
  if (w) return Number(w[1]) > 0 ? { kind: 'shares', value: Number(w[1]) } : null;
  const v = parseAmount(s, decimals);
  return v ? { kind: 'amount', value: v } : null;
}

/**
 * The people of a command and their values, from its tokens → { entries, kind, paidBy, words } or
 * { error: { code } }. `kind` is null when nobody has a value (an equal split).
 */
export function readPeople(tokens, decimals) {
  const entries = [];
  const words = [];
  let kind = null;
  let paidBy = null;
  for (const token of tokens) {
    const paid = /^paid=(.+)$/i.exec(token);
    if (paid) {
      const who = readMention(paid[1]);
      if (!who || who.value != null) return { error: { code: 'bad_payer' } };
      paidBy = who.ref;
      continue;
    }
    const who = readMention(token);
    if (!who) { words.push(token); continue; }
    let value = null;
    if (who.value != null) {
      const v = readValue(who.value, decimals);
      if (!v) return { error: { code: 'bad_value', vars: { value: who.value } } };
      if (kind && kind !== v.kind) return { error: { code: 'mixed' } };
      kind = v.kind;
      value = v.value;
    }
    entries.push({ ref: who.ref, value });
  }
  if (kind && kind !== 'amount' && entries.some((e) => e.value == null)) return { error: { code: 'missing_amount' } };
  return { entries, kind, paidBy, words };
}

/**
 * The arguments of /add → { amount, title, entries, kind, paidBy } or { error: { code, vars? } }.
 * `entries` is [] for "everyone"; the caller turns it into a card or an expense.
 */
export function parseAdd(args, decimals) {
  const tokens = String(args ?? '').split(/\s+/).filter(Boolean);
  if (!tokens.length) return { error: { code: 'usage' } };
  const amount = parseAmount(tokens[0], decimals);
  if (!amount) return { error: { code: 'bad_amount', vars: { amount: tokens[0] } } };
  const people = readPeople(tokens.slice(1), decimals);
  if (people.error) return people;
  return { amount, title: clip(people.words.join(' '), MAX_TITLE), entries: people.entries, kind: people.kind, paidBy: people.paidBy };
}

/** A reply to a custom-shares prompt: only people with values → { entries, kind } or { error }. */
export function parseShareReply(text, decimals) {
  const people = readPeople(String(text ?? '').split(/\s+/).filter(Boolean), decimals);
  if (people.error) return people;
  if (!people.entries.length || !people.kind) return { error: { code: 'usage_custom' } };
  if (people.words.length || people.paidBy) return { error: { code: 'usage_custom' } };
  return { entries: people.entries, kind: people.kind };
}

/** /settle @ann 20 → { ref, amount (null = all the sender owes ann) } or { error }. */
export function parseSettle(args, decimals) {
  const tokens = String(args ?? '').split(/\s+/).filter(Boolean);
  if (!tokens.length || tokens.length > 2) return { error: { code: 'usage_settle' } };
  const who = readMention(tokens[0]);
  if (!who || who.value != null) return { error: { code: 'usage_settle' } };
  if (tokens.length === 1) return { ref: who.ref, amount: null };
  const amount = parseAmount(tokens[1], decimals);
  return amount ? { ref: who.ref, amount } : { error: { code: 'bad_amount', vars: { amount: tokens[1] } } };
}
