// What the bot says: expense lines, balance screens, the history page and the expense card.
// Pure functions from rows to { text, reply_markup } (balances also carry a widget for the
// private chat). Names and titles are escaped here, so strings.js stays free of raw user text.

import { formatAmount } from './money.js';
import { PAGE_SIZE } from './config.js';
import { t } from './strings.js';
import { clip, displayName, esc } from './util.js';
import { fit } from './widgets/index.js';

export const fmt = (pool, minor) => formatAmount(minor, pool.decimals, pool.currency);

const memberOf = (people, id) => people.get(id) ?? { userId: id };
export const nameOf = (people, id) => esc(displayName(memberOf(people, id)));
const plainName = (people, id, n = 14) => clip(displayName(memberOf(people, id)), n);
const stripTags = (s) => s.replace(/<[^>]+>/g, '');
const html = (text, reply_markup) => ({ text, parse_mode: 'HTML', ...(reply_markup && { reply_markup }) });

/** Inline-keyboard rows from buttons, `per` to a row. */
export function rowsOf(buttons, per = 2) {
  const rows = [];
  for (let i = 0; i < buttons.length; i += per) rows.push(buttons.slice(i, i + per));
  return rows;
}

// --- expenses ------------------------------------------------------------------------

const sign = (v) => (v > 0 ? '+' : v < 0 ? '-' : '');

/** "4 people, 15.00 EUR each" when every share is the same, else each person's amount. */
export function splitText(locale, pool, people, shares) {
  if (shares.length > 1 && shares.every(([, v]) => v === shares[0][1])) {
    return t(locale, 'split_each', { n: shares.length, each: fmt(pool, shares[0][1]) });
  }
  const list = shares.map(([id, v]) => (shares.length === 1 ? nameOf(people, id) : `${nameOf(people, id)} ${fmt(pool, v)}`)).join(' · ');
  return t(locale, 'split_list', { list });
}

const titleOf = (locale, row) => esc(row.title || t(locale, 'untitled'));

/** The confirmation of a recorded expense or payment. */
export function recordText(locale, pool, people, row) {
  if (row.kind === 'settle') {
    return t(locale, 'settle_added', {
      no: row.no, from: nameOf(people, row.payerId), to: nameOf(people, row.shares[0][0]), amount: fmt(pool, row.amount),
    });
  }
  return t(locale, 'expense_added', {
    no: row.no, title: titleOf(locale, row), amount: fmt(pool, row.amount), payer: nameOf(people, row.payerId),
    split: splitText(locale, pool, people, row.shares),
  });
}

/** A short description of a row: what /undo says it took back. */
export function rowLabel(locale, pool, people, row) {
  return row.kind === 'settle'
    ? `${nameOf(people, row.payerId)} → ${nameOf(people, row.shares[0][0])} ${fmt(pool, row.amount)}`
    : `${titleOf(locale, row)} ${fmt(pool, row.amount)}`;
}

export const undoKeyboard = (locale, no) => ({ inline_keyboard: [[{ text: t(locale, 'btn_undo'), callback_data: `u:${no}` }]] });
export const restoreKeyboard = (locale, no) => ({ inline_keyboard: [[{ text: t(locale, 'btn_restore'), callback_data: `r:${no}` }]] });

// --- members -------------------------------------------------------------------------

export function membersView(locale, active) {
  if (!active.length) return html(t(locale, 'members_none'));
  const lines = active.map((m) => `• ${esc(displayName(m))}${m.username ? ` @${esc(m.username)}` : ''}`);
  return html(`${t(locale, 'members_title', { n: active.length })}\n${lines.join('\n')}`);
}

export const joinKeyboard = (locale) => ({ inline_keyboard: [[{ text: t(locale, 'btn_join'), callback_data: 'j' }]] });

// --- balances ------------------------------------------------------------------------

/** People with a balance, the ones owed most first. [[userId, net], …] */
export const ranked = (net) => [...net].sort((a, b) => b[1] - a[1] || a[0] - b[0]);

/** Where one person stands: "you are owed 10.00 EUR", "you owe …", "all settled". */
export function standing(locale, pool, net, userId) {
  const v = net.get(userId) ?? 0;
  if (v > 0) return t(locale, 'bal_owed', { amount: fmt(pool, v) });
  if (v < 0) return t(locale, 'bal_owes', { amount: fmt(pool, -v) });
  return t(locale, 'bal_even');
}

const payments = (st, mode) => (mode === 'd' ? st.direct : st.simple);

/**
 * The balances of a pool. `mode` 's' = fewest payments, 'd' = pair by pair. `ctx` decides the
 * buttons: { prefix: 'b' } in a group (payment buttons that record a settlement), or
 * { prefix: 'pb', chatId, back: true, userId } in the private chat (a widget and a way back).
 */
export function balanceView(locale, st, mode, ctx) {
  const { pool, people, net } = st;
  const title = esc(pool.title || '');
  const lines = [t(locale, 'balance_title', { pool: title })];
  if (!st.count) lines.push('', t(locale, 'balance_none'));
  else if (!net.size) lines.push('', t(locale, 'balance_even'));
  else {
    lines.push('');
    for (const [id, v] of ranked(net)) lines.push(`${v > 0 ? '🟢' : '🔴'} ${nameOf(people, id)}  ${sign(v)}${fmt(pool, Math.abs(v))}`);
    lines.push('', t(locale, mode === 'd' ? 'balance_direct' : 'balance_to_settle'));
    for (const p of payments(st, mode)) lines.push(`${nameOf(people, p.from)} → ${nameOf(people, p.to)}: ${fmt(pool, p.amount)}`);
  }
  if (ctx.userId != null && net.has(ctx.userId)) lines.splice(1, 0, `👤 ${standing(locale, pool, net, ctx.userId)}`);
  const text = lines.join('\n');

  const data = (m) => (ctx.chatId != null ? `${ctx.prefix}:${ctx.chatId}:${m}` : `${ctx.prefix}:${m}`);
  const rows = [];
  if (net.size) {
    rows.push([
      { text: `${mode === 's' ? '✔ ' : ''}${t(locale, 'btn_simple')}`, callback_data: data('s') },
      { text: `${mode === 'd' ? '✔ ' : ''}${t(locale, 'btn_direct')}`, callback_data: data('d') },
    ]);
    if (ctx.prefix === 'b') {
      for (const p of payments(st, mode).slice(0, 6)) {
        rows.push([{
          text: t(locale, 'btn_pay', { from: plainName(people, p.from, 10), to: plainName(people, p.to, 10), amount: fmt(pool, p.amount) }),
          callback_data: `s:${p.from}:${p.to}:${p.amount}`,
        }]);
      }
    }
  }
  rows.push([{ text: t(locale, 'btn_refresh'), callback_data: data(mode) }]);
  if (ctx.back) rows.push([{ text: t(locale, 'btn_back_list'), callback_data: 'my' }]);

  const card = { ...html(text, { inline_keyboard: rows }), keyboard: rows };
  if (ctx.widget) return { ...card, widget: balancesWidget(locale, st, mode, ctx.userId) };
  return card;
}

/** The private chat's widget payload: ≤1024 bytes, shrunk (fewer rows, shorter names) until it fits. */
export function balancesWidget(locale, st, mode, userId) {
  const { pool, people, net } = st;
  const list = ranked(net);
  const pays = payments(st, mode);
  const title = clip(pool.title || '', 40);
  const data = fit((level) => {
    const rowsMax = Math.max(2, 8 - level);
    const payMax = Math.max(0, 5 - Math.ceil(level / 2));
    const nameLen = Math.max(6, 14 - level);
    if (level > 10) return null;
    const half = Math.ceil(rowsMax / 2);
    const picked = list.length > rowsMax ? [...list.slice(0, half), ...list.slice(list.length - (rowsMax - half))] : list;
    const p = picked.map(([id, v]) => [plainName(people, id, nameLen), v]);
    const s = pays.slice(0, payMax).map((x) => [plainName(people, x.from, nameLen), plainName(people, x.to, nameLen), x.amount]);
    const y = picked.findIndex(([id]) => id === userId);
    return {
      l: [clip(title, 40 - level * 2), net.has(userId) ? clip(standing(locale, pool, net, userId), 40) : '', stripTags(t(locale, mode === 'd' ? 'balance_direct' : 'balance_to_settle')), stripTags(t(locale, st.count ? 'balance_even' : 'balance_none')), pool.currency || ''],
      r: locale === 'fa' || locale === 'ar' ? 1 : 0,
      d: pool.decimals,
      y,
      p,
      s,
    };
  });
  if (!data) return null;
  const height = 58 + (data.l[1] ? 14 : 0) + Math.max(data.p.length, 1) * 28 + (data.s.length ? 36 + data.s.length * 22 : 0);
  return { kind: 'balances', height, data };
}

// --- history -------------------------------------------------------------------------

/** One page of the live ledger, newest first. `rows` is PAGE_SIZE + 1 long when there is a next page. */
export function historyView(locale, pool, people, rows, page) {
  if (!rows.length) return html(`${t(locale, 'history_title', { pool: esc(pool.title || '') })}\n\n${t(locale, 'history_empty')}`);
  const shown = rows.slice(0, PAGE_SIZE);
  const lines = shown.map((r) => (r.kind === 'settle'
    ? t(locale, 'history_settle_row', { no: r.no, from: nameOf(people, r.payerId), to: nameOf(people, r.shares[0][0]), amount: fmt(pool, r.amount) })
    : t(locale, 'history_row', { no: r.no, title: titleOf(locale, r), amount: fmt(pool, r.amount), payer: nameOf(people, r.payerId) })));
  const keyboard = rowsOf(shown.map((r) => ({ text: `↩️ #${r.no}`, callback_data: `u:${r.no}:${page}` })), 4);
  const nav = [];
  if (page > 0) nav.push({ text: '‹', callback_data: `h:${page - 1}` });
  if (rows.length > PAGE_SIZE) nav.push({ text: '›', callback_data: `h:${page + 1}` });
  if (nav.length) keyboard.push(nav);
  return html(`${t(locale, 'history_title', { pool: esc(pool.title || '') })}\n\n${lines.join('\n')}`, { inline_keyboard: keyboard });
}

// --- the expense card ----------------------------------------------------------------

const check = (on) => (on ? '☑️' : '⬜');

/** The numbered people of a custom-shares card, for the reply that names them. */
export const rosterOf = (active) => active.map((m) => m.userId);

/** The open expense card: `draft` is its row, `active` the pool's current members. */
export function cardView(locale, pool, people, draft, active) {
  const id = draft.id;
  const btn = (text, data) => ({ text, callback_data: `d:${id}:${data}` });
  const title = draft.title ? `${esc(draft.title)}\n` : '';
  const head = `${t(locale, 'card_title')}\n${t(locale, 'card_body', { title, amount: fmt(pool, draft.amount), payer: nameOf(people, draft.payerId) })}`;
  const picks = new Set(draft.picks ?? []);

  if (draft.mode === 'payer') {
    const rows = rowsOf(active.map((m) => btn(`${m.userId === draft.payerId ? '💳 ' : ''}${clip(displayName(m), 18)}`, `w:${m.userId}`)));
    rows.push([btn(t(locale, 'btn_back'), 'b')]);
    return html(`${head}\n\n${t(locale, 'card_payer_prompt')}`, { inline_keyboard: rows });
  }
  if (draft.mode === 'pick') {
    const rows = rowsOf(active.map((m) => btn(`${check(picks.has(m.userId))} ${clip(displayName(m), 18)}`, `t:${m.userId}`)));
    const n = active.filter((m) => picks.has(m.userId)).length;
    rows.push([btn(t(locale, 'btn_back'), 'b'), btn(t(locale, 'btn_done', { n }), 'ok')]);
    return html(`${head}\n\n${t(locale, 'card_pick_prompt')}`, { inline_keyboard: rows });
  }
  if (draft.mode === 'custom') {
    const list = (draft.roster ?? []).map((uid, i) => {
      const m = memberOf(people, uid);
      return `#${i + 1} ${esc(displayName(m))}${m.username ? ` @${esc(m.username)}` : ''}`;
    }).join('\n');
    return html(`${head}\n\n${t(locale, 'card_custom_prompt', { list })}`, { inline_keyboard: [[btn(t(locale, 'btn_back'), 'b'), btn(t(locale, 'btn_cancel'), 'x')]] });
  }
  return html(`${head}\n${t(locale, 'card_split_all', { n: active.length })}`, {
    inline_keyboard: [
      [btn(t(locale, 'btn_equal'), 'e'), btn(t(locale, 'btn_pick'), 'p')],
      [btn(t(locale, 'btn_custom'), 'c')],
      [btn(t(locale, 'btn_payer', { name: clip(displayName(memberOf(people, draft.payerId)), 16) }), 'w')],
      [btn(t(locale, 'btn_cancel'), 'x')],
    ],
  });
}
