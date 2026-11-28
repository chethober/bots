// The expense-split module in a group: join, add, balances, settle, history, undo, currency.
// The pool is the group's `pools` row; the ledger rows are never edited, only undone.

import { api } from 'sdk';
import { MAX_MEMBERS, PAGE_SIZE } from './config.js';
import { nameOfUser } from './chat.js';
import { textWithMentions } from './ctx.js';
import {
  addExpense, createDraft, deleteDraft, getDraft, getDraftByMsg, getExpense, joinMember, lastLive, leaveMember, liveCount,
  poolState, recentExpenses, resolveRef, restoreExpense, undoExpense, updateDraft, updatePool, activeMembers,
} from './ledger.js';
import { decimalsFor, parseCurrency } from './money.js';
import { parseAdd, parseCommand, parseSettle, parseShareReply } from './parse.js';
import { buildShares } from './split.js';
import { BOT_USERNAME } from './config.js';
import { balanceView, cardView, fmt, historyView, joinKeyboard, membersView, nameOf, recordText, restoreKeyboard, rosterOf, rowLabel, undoKeyboard } from './views.js';
import { esc } from './util.js';

const ANON = 1087968824;

async function realUser(ctx) {
  if (!ctx.from || ctx.from.id === ANON || ctx.message.sender_chat) {
    await ctx.reply(ctx.t('err_anon'));
    return null;
  }
  return ctx.from;
}

/** The text of an error from parse.js / split.js / ledger.js. */
export function errorText(ctx, pool, error) {
  const v = { ...(error.vars ?? {}) };
  if (error.code === 'sum') { v.sum = fmt(pool, v.sum); v.amount = fmt(pool, v.amount); }
  if (error.code === 'percent') v.sum = `${v.sum / 100}%`;
  return ctx.t(`err_${error.code}`, v);
}

const html = (view) => ({ parse_mode: 'HTML', ...(view.reply_markup && { reply_markup: view.reply_markup }) });

/** Joins the sender to the pool → the message to say. */
export async function joinText(ctx, user) {
  const r = await joinMember(ctx.chatId, user);
  const name = esc(nameOfUser(user));
  if (r.status === 'full') return ctx.t('pool_full', { max: MAX_MEMBERS });
  if (r.status === 'already') return ctx.t('already_in', { name });
  return ctx.t('joined', { name, n: (await activeMembers(ctx.chatId)).length });
}

export async function cmdJoin(ctx) {
  const user = await realUser(ctx);
  if (user) await ctx.reply(await joinText(ctx, user));
}

export async function cmdLeave(ctx) {
  const user = await realUser(ctx);
  if (!user) return;
  const left = await leaveMember(ctx.chatId, user.id);
  await ctx.reply(left ? ctx.t('left_pool', { name: esc(nameOfUser(user)) }) : ctx.t('not_in_pool_leave'));
}

export async function cmdMembers(ctx) {
  const view = membersView(ctx.locale, await activeMembers(ctx.chatId));
  await ctx.reply(view.text, { reply_markup: view.reply_markup ?? joinKeyboard(ctx.locale) });
}

/** The command's arguments with text mentions written as @#id. */
const argsOf = (ctx) => parseCommand(textWithMentions(ctx.message), BOT_USERNAME)?.args ?? ctx.args;

export async function cmdAdd(ctx) {
  const user = await realUser(ctx);
  if (!user) return;
  const { pool } = ctx;
  const parsed = parseAdd(argsOf(ctx), pool.decimals);
  if (parsed.error) return ctx.reply(errorText(ctx, pool, parsed.error));
  const joined = await joinMember(ctx.chatId, user);
  if (joined.status === 'full') return ctx.reply(ctx.t('pool_full', { max: MAX_MEMBERS }));
  const active = await activeMembers(ctx.chatId);
  const ctxRef = { people: active, meId: user.id };
  let payerId = user.id;
  if (parsed.paidBy) {
    const r = resolveRef(parsed.paidBy, ctxRef);
    if (r.error) return ctx.reply(errorText(ctx, pool, r.error));
    payerId = r.id;
  }
  const entries = [];
  for (const e of parsed.entries) {
    const r = resolveRef(e.ref, ctxRef);
    if (r.error) return ctx.reply(errorText(ctx, pool, r.error));
    entries.push({ id: r.id, value: e.value });
  }
  const srcKey = `m:${ctx.message.message_id}`;
  if (!entries.length) {
    if (active.length < 2) return ctx.reply(ctx.t('err_nobody'));
    const draft = await createDraft({ chatId: ctx.chatId, threadId: ctx.threadId, userId: user.id, title: parsed.title, amount: parsed.amount, payerId, mode: 'equal', srcKey });
    if (!draft) return null;
    const st = await poolState(ctx.chatId);
    const view = cardView(ctx.locale, pool, st.people, draft, st.active);
    const sent = await ctx.say(view.text, html(view));
    await updateDraft(draft.id, { msgId: sent.message_id });
    return null;
  }
  const built = buildShares({ amount: parsed.amount, kind: parsed.kind, entries, offset: ctx.message.message_id });
  if (built.error) return ctx.reply(errorText(ctx, pool, built.error));
  const { row, duplicate } = await addExpense({ chatId: ctx.chatId, title: parsed.title, amount: parsed.amount, payerId, shares: built.shares, createdBy: user.id, srcKey });
  if (duplicate) return null;
  const st = await poolState(ctx.chatId);
  await ctx.reply(recordText(ctx.locale, pool, st.people, row), { reply_markup: undoKeyboard(ctx.locale, row.no) });
  return null;
}

export async function cmdBalance(ctx) {
  const st = await poolState(ctx.chatId);
  const view = balanceView(ctx.locale, st, 's', { prefix: 'b', userId: ctx.from?.id });
  await ctx.reply(view.text, { reply_markup: view.reply_markup });
}

export async function cmdSettle(ctx) {
  const user = await realUser(ctx);
  if (!user) return;
  const { pool } = ctx;
  const parsed = parseSettle(argsOf(ctx), pool.decimals);
  if (parsed.error) return ctx.reply(errorText(ctx, pool, parsed.error));
  const st = await poolState(ctx.chatId);
  const target = resolveRef(parsed.ref, { people: st.active, meId: user.id });
  if (target.error) return ctx.reply(errorText(ctx, pool, target.error));
  if (target.id === user.id) return ctx.reply(ctx.t('err_settle_self'));
  let amount = parsed.amount;
  if (amount == null) {
    amount = st.direct.find((p) => p.from === user.id && p.to === target.id)?.amount ?? 0;
    if (!amount) return ctx.reply(ctx.t('err_settle_none', { who: nameOf(st.people, target.id) }));
  }
  const { row, duplicate } = await addExpense({ chatId: ctx.chatId, kind: 'settle', amount, payerId: user.id, shares: [[target.id, amount]], createdBy: user.id, srcKey: `m:${ctx.message.message_id}` });
  if (duplicate) return;
  await ctx.reply(recordText(ctx.locale, pool, st.people, row), { reply_markup: undoKeyboard(ctx.locale, row.no) });
}

async function historyPage(ctx, page) {
  const [st, rows] = await Promise.all([poolState(ctx.chatId), recentExpenses(ctx.chatId, PAGE_SIZE + 1, page * PAGE_SIZE)]);
  return historyView(ctx.locale, ctx.pool, st.people, rows, page);
}

export async function cmdHistory(ctx) {
  const view = await historyPage(ctx, 0);
  await ctx.reply(view.text, { reply_markup: view.reply_markup });
}

const mayChange = async (ctx, row, userId) => row.createdBy === userId || row.payerId === userId || (await ctx.isAdmin());

/** Takes a row back (no = null: the newest). → { text, keyboard } or { error } */
async function doUndo(ctx, no, userId) {
  const row = no == null ? await lastLive(ctx.chatId) : await getExpense(ctx.chatId, no);
  if (!row) return { error: ctx.t(no == null ? 'undo_none' : 'undo_missing', { no }) };
  if (row.deletedAt) return { error: ctx.t('undo_already', { no: row.no }) };
  if (!(await mayChange(ctx, row, userId))) return { error: ctx.t('undo_denied', { no: row.no }) };
  const done = await undoExpense(ctx.chatId, row.no, userId);
  if (!done) return { error: ctx.t('undo_already', { no: row.no }) };
  const st = await poolState(ctx.chatId);
  return { row: done, text: ctx.t('undone', { no: done.no, what: rowLabel(ctx.locale, ctx.pool, st.people, done) }) };
}

const numberArg = (ctx) => {
  const raw = ctx.args.replace(/^#/, '').trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : NaN;
};

export async function cmdUndo(ctx) {
  const user = await realUser(ctx);
  if (!user) return;
  const no = numberArg(ctx);
  if (Number.isNaN(no)) return ctx.reply(ctx.t('err_number'));
  const r = await doUndo(ctx, no, user.id);
  if (r.error) return ctx.reply(r.error);
  await ctx.reply(r.text, { reply_markup: restoreKeyboard(ctx.locale, r.row.no) });
}

async function doRestore(ctx, no) {
  const row = await getExpense(ctx.chatId, no);
  if (!row) return { error: ctx.t('undo_missing', { no }) };
  const back = await restoreExpense(ctx.chatId, no);
  if (!back) return { error: ctx.t('restore_not_undone', { no }) };
  const st = await poolState(ctx.chatId);
  return { row: back, text: ctx.t('restored', { no, what: rowLabel(ctx.locale, ctx.pool, st.people, back) }) };
}

export async function cmdRestore(ctx) {
  if (!(await realUser(ctx))) return;
  const no = numberArg(ctx);
  if (no == null || Number.isNaN(no)) return ctx.reply(ctx.t('err_number'));
  const r = await doRestore(ctx, no);
  if (r.error) return ctx.reply(r.error);
  await ctx.reply(r.text, { reply_markup: undoKeyboard(ctx.locale, no) });
}

export async function cmdCurrency(ctx) {
  const { pool } = ctx;
  if (!ctx.args) return ctx.reply(ctx.t('currency_show', { currency: pool.currency ? esc(pool.currency) : ctx.t('currency_none') }));
  const code = parseCurrency(ctx.args);
  if (!code) return ctx.reply(ctx.t('err_currency'));
  const decimals = decimalsFor(code);
  if (decimals !== pool.decimals && (await liveCount(ctx.chatId))) return ctx.reply(ctx.t('err_currency_locked', { decimals: pool.decimals }));
  await updatePool(ctx.chatId, { currency: code, decimals });
  await ctx.reply(ctx.t('currency_set', { currency: esc(code) }));
}

// --- buttons -----------------------------------------------------------------------------

async function edit(ctx, view) {
  await api.editMessageText({
    chat_id: ctx.chatId, message_id: ctx.message.message_id, text: view.text, parse_mode: 'HTML',
    ...(view.reply_markup && { reply_markup: view.reply_markup }),
  }).catch((e) => { if (!/not modified/i.test(e.description ?? '')) throw e; });
}

/** Taps on expense buttons in a group. → the key (or { text }) of the toast to show, or null. */
export async function expenseButton(ctx, prefix, parts) {
  const user = ctx.from;
  if (prefix === 'j') {
    const text = await joinText(ctx, user);
    await ctx.say(text);
    return null;
  }
  if (prefix === 'b') {
    const st = await poolState(ctx.chatId);
    await edit(ctx, balanceView(ctx.locale, st, parts[0] === 'd' ? 'd' : 's', { prefix: 'b', userId: user.id }));
    return null;
  }
  if (prefix === 's') {
    const [from, to, amount] = parts.map(Number);
    if (user.id !== from && user.id !== to) {
      const st = await poolState(ctx.chatId);
      return { text: ctx.t('pay_not_yours', { from: plain(st.people, from), to: plain(st.people, to) }) };
    }
    const st = await poolState(ctx.chatId);
    const live = [...st.simple, ...st.direct].some((p) => p.from === from && p.to === to && p.amount === amount);
    if (!live) return { text: ctx.t('pay_stale') };
    const { row, duplicate } = await addExpense({ chatId: ctx.chatId, kind: 'settle', amount, payerId: from, shares: [[to, amount]], createdBy: user.id, srcKey: `q:${ctx.queryId}` });
    if (!duplicate) await ctx.say(recordText(ctx.locale, ctx.pool, st.people, row), { reply_markup: undoKeyboard(ctx.locale, row.no) });
    return null;
  }
  if (prefix === 'h') {
    await edit(ctx, await historyPage(ctx, Math.max(0, Number(parts[0]) || 0)));
    return null;
  }
  if (prefix === 'u' || prefix === 'r') {
    const no = Number(parts[0]);
    const r = prefix === 'u' ? await doUndo(ctx, no, user.id) : await doRestore(ctx, no);
    if (r.error) return { text: r.error };
    if (parts[1] != null && prefix === 'u') await edit(ctx, await historyPage(ctx, Number(parts[1]) || 0));
    else await ctx.say(r.text, { reply_markup: prefix === 'u' ? restoreKeyboard(ctx.locale, no) : undoKeyboard(ctx.locale, no) });
    return prefix === 'u' ? { text: ctx.t('undone_toast', { no }) } : null;
  }
  if (prefix === 'd') return draftButton(ctx, Number(parts[0]), parts[1], parts[2]);
  return null;
}

const plain = (people, id) => (people.get(id)?.name ?? String(id));

async function redrawCard(ctx, draft) {
  const st = await poolState(ctx.chatId);
  await edit(ctx, cardView(ctx.locale, ctx.pool, st.people, draft, st.active));
}

/** The buttons of the expense card (see views.cardView). */
async function draftButton(ctx, id, action, arg) {
  const draft = await getDraft(id);
  if (!draft || draft.chatId !== ctx.chatId) return { text: ctx.t('card_closed') };
  if (draft.userId !== ctx.from.id) {
    const st = await poolState(ctx.chatId);
    return { text: ctx.t('card_not_yours', { name: plain(st.people, draft.userId) }) };
  }
  const patch = async (p) => { Object.assign(draft, p); await updateDraft(id, p); };
  if (action === 'x') {
    await deleteDraft(id);
    await edit(ctx, { text: ctx.t('card_cancelled') });
    return null;
  }
  if (action === 'b') { await patch({ mode: 'equal' }); await redrawCard(ctx, draft); return null; }
  if (action === 'w' && arg == null) { await patch({ mode: 'payer' }); await redrawCard(ctx, draft); return null; }
  if (action === 'w') { await patch({ payerId: Number(arg), mode: 'equal' }); await redrawCard(ctx, draft); return null; }
  const st = await poolState(ctx.chatId);
  if (action === 'e') return finishDraft(ctx, draft, st, st.active.map((m) => ({ id: m.userId, value: null })), null);
  if (action === 'p') { await patch({ mode: 'pick', picks: [] }); await redrawCard(ctx, draft); return null; }
  if (action === 't') {
    const uid = Number(arg);
    const picks = new Set(draft.picks ?? []);
    if (picks.has(uid)) picks.delete(uid); else picks.add(uid);
    await patch({ picks: [...picks] });
    await redrawCard(ctx, draft);
    return null;
  }
  if (action === 'ok') {
    const picked = st.active.filter((m) => (draft.picks ?? []).includes(m.userId));
    if (!picked.length) return { text: ctx.t('card_pick_none') };
    return finishDraft(ctx, draft, st, picked.map((m) => ({ id: m.userId, value: null })), null);
  }
  if (action === 'c') { await patch({ mode: 'custom', roster: rosterOf(st.active) }); await redrawCard(ctx, draft); return null; }
  return null;
}

async function finishDraft(ctx, draft, st, entries, kind) {
  const built = buildShares({ amount: draft.amount, kind, entries, offset: draft.id });
  if (built.error) return { text: errorText(ctx, ctx.pool, built.error) };
  const { row, duplicate } = await addExpense({ chatId: ctx.chatId, title: draft.title, amount: draft.amount, payerId: draft.payerId, shares: built.shares, createdBy: draft.userId, srcKey: `d:${draft.id}` });
  await deleteDraft(draft.id);
  if (duplicate) return null;
  const fresh = await poolState(ctx.chatId);
  await edit(ctx, { text: recordText(ctx.locale, ctx.pool, fresh.people, row), reply_markup: undoKeyboard(ctx.locale, row.no) });
  return null;
}

/** A reply to an expense card in custom mode: "@ann=30 @bob=20". → true when it was one. */
export async function customReply(ctx) {
  const { message } = ctx;
  const target = message.reply_to_message;
  if (!target || !message.text || !message.from) return false;
  const draft = await getDraftByMsg(ctx.chatId, target.message_id);
  if (!draft || draft.mode !== 'custom' || draft.userId !== message.from.id) return false;
  const parsed = parseShareReply(textWithMentions(message), ctx.pool.decimals);
  if (parsed.error) { await ctx.reply(errorText(ctx, ctx.pool, parsed.error)); return true; }
  const st = await poolState(ctx.chatId);
  const entries = [];
  for (const e of parsed.entries) {
    const r = resolveRef(e.ref, { people: st.active, meId: message.from.id, roster: draft.roster ?? [] });
    if (r.error) { await ctx.reply(errorText(ctx, ctx.pool, r.error)); return true; }
    entries.push({ id: r.id, value: e.value });
  }
  const built = buildShares({ amount: draft.amount, kind: parsed.kind, entries, offset: draft.id });
  if (built.error) { await ctx.reply(errorText(ctx, ctx.pool, built.error)); return true; }
  const { row, duplicate } = await addExpense({ chatId: ctx.chatId, title: draft.title, amount: draft.amount, payerId: draft.payerId, shares: built.shares, createdBy: draft.userId, srcKey: `d:${draft.id}` });
  await deleteDraft(draft.id);
  if (duplicate) return true;
  const fresh = await poolState(ctx.chatId);
  await api.editMessageText({ chat_id: ctx.chatId, message_id: target.message_id, text: recordText(ctx.locale, ctx.pool, fresh.people, row), parse_mode: 'HTML', reply_markup: undoKeyboard(ctx.locale, row.no) }).catch(() => {});
  return true;
}
