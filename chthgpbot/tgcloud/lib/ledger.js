// The database side of a pool: the pool itself, its members, the expense ledger and the open
// expense cards (drafts). Balances are always computed from the ledger rows, never stored, so they
// can't drift from the expenses behind them.

import { db } from 'sdk';
import { and, desc, eq, inArray, isNotNull, isNull, lt } from 'sdk/db';
import { drafts, expenses, members, pools } from '../schema.js';
import { DRAFT_TTL_SEC, MAX_MEMBERS, MAX_POOLS } from './config.js';
import { balancesOf, directDebts, simplify } from './split.js';
import { now } from './util.js';

// --- pools -----------------------------------------------------------------------------

export const getPool = (chatId) => db.select().from(pools).where(eq(pools.chatId, chatId)).get();

/** The pool of a group chat, created on first use. `locale` is the new pool's language. */
export async function ensurePool(chat, { by = null, locale = 'en' } = {}) {
  const existing = await getPool(chat.id);
  if (!existing) {
    await db.insert(pools).values({
      chatId: chat.id, title: chat.title ?? null, type: chat.type, locale, createdBy: by, createdAt: now(),
    }).onConflictDoNothing().run();
    return getPool(chat.id);
  }
  const patch = {};
  if (chat.title && chat.title !== existing.title) patch.title = chat.title;
  if (chat.type && chat.type !== existing.type) patch.type = chat.type;
  if (!existing.active) patch.active = 1;
  if (Object.keys(patch).length) {
    await db.update(pools).set(patch).where(eq(pools.chatId, chat.id)).run();
    return { ...existing, ...patch };
  }
  return existing;
}

export const updatePool = (chatId, patch) => db.update(pools).set(patch).where(eq(pools.chatId, chatId)).run();

/**
 * Telegram gives a group a new chat id when it becomes a supergroup: the pool, its members,
 * expenses and open cards move to the new id. → false when there is nothing to move, or the new
 * chat already has expenses of its own.
 */
export async function migratePool(oldId, newId) {
  if (oldId === newId || !(await getPool(oldId))) return false;
  if (await getPool(newId)) {
    if (await db.$count(expenses, eq(expenses.chatId, newId))) return false;
    await db.delete(members).where(eq(members.chatId, newId)).run();
    await db.delete(drafts).where(eq(drafts.chatId, newId)).run();
    await db.delete(pools).where(eq(pools.chatId, newId)).run();
  }
  await db.update(members).set({ chatId: newId }).where(eq(members.chatId, oldId)).run();
  await db.update(expenses).set({ chatId: newId }).where(eq(expenses.chatId, oldId)).run();
  await db.update(drafts).set({ chatId: newId }).where(eq(drafts.chatId, oldId)).run();
  await db.update(pools).set({ chatId: newId, type: 'supergroup' }).where(eq(pools.chatId, oldId)).run();
  return true;
}

// --- members ---------------------------------------------------------------------------

const fullName = (u) => [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || String(u.id);

export const getMember = (chatId, userId) =>
  db.select().from(members).where(and(eq(members.chatId, chatId), eq(members.userId, userId))).get();

export const activeMembers = (chatId) =>
  db.select().from(members).where(and(eq(members.chatId, chatId), eq(members.active, 1))).orderBy(members.id).all();

export const allMembers = (chatId) => db.select().from(members).where(eq(members.chatId, chatId)).all();

/**
 * Adds a Telegram user to a pool (or brings them back). → { status, member } with status
 * 'joined' | 'rejoined' | 'already' | 'full'. Their name and @username are refreshed either way.
 */
export async function joinMember(chatId, user) {
  const name = fullName(user);
  const username = user.username ? user.username.toLowerCase() : null;
  const existing = await getMember(chatId, user.id);
  if (existing?.active) {
    if (existing.name !== name || existing.username !== username) {
      await db.update(members).set({ name, username }).where(eq(members.id, existing.id)).run();
    }
    return { status: 'already', member: { ...existing, name, username } };
  }
  if ((await db.$count(members, and(eq(members.chatId, chatId), eq(members.active, 1)))) >= MAX_MEMBERS) {
    return { status: 'full', member: existing ?? null };
  }
  if (existing) {
    await db.update(members).set({ name, username, active: 1 }).where(eq(members.id, existing.id)).run();
    return { status: 'rejoined', member: { ...existing, name, username, active: 1 } };
  }
  await db.insert(members).values({ chatId, userId: user.id, name, username, active: 1, joinedAt: now() })
    .onConflictDoNothing().run();
  return { status: 'joined', member: await getMember(chatId, user.id) };
}

/** Takes a member out of future "everyone" splits. Their balance stays. → true when they were in. */
export async function leaveMember(chatId, userId) {
  const m = await getMember(chatId, userId);
  if (!m?.active) return false;
  await db.update(members).set({ active: 0 }).where(eq(members.id, m.id)).run();
  return true;
}

/** The pools a person is in, newest membership last: [{ pool, member }]. */
export async function poolsOfUser(userId) {
  const rows = await db.select().from(members).where(and(eq(members.userId, userId), eq(members.active, 1))).limit(MAX_POOLS).all();
  if (!rows.length) return [];
  const found = await db.select().from(pools).where(inArray(pools.chatId, rows.map((r) => r.chatId))).all();
  const byChat = new Map(found.map((p) => [p.chatId, p]));
  return rows.map((member) => ({ member, pool: byChat.get(member.chatId) })).filter((x) => x.pool)
    .sort((a, b) => String(a.pool.title ?? '').localeCompare(String(b.pool.title ?? '')));
}

/**
 * Who a reference names, among the pool's active members → { id } or { error: { code, vars } }.
 * `me` is the sender, `roster` the numbered people of a custom-shares card.
 */
export function resolveRef(ref, { people, meId, roster = [] }) {
  const active = new Map(people.map((m) => [m.userId, m]));
  if (ref.type === 'me') return active.has(meId) ? { id: meId } : { error: { code: 'not_member', vars: { who: '@me' } } };
  if (ref.type === 'id') return active.has(ref.id) ? { id: ref.id } : { error: { code: 'not_member', vars: { who: String(ref.id) } } };
  if (ref.type === 'index') {
    const id = roster[ref.n - 1];
    return active.has(id) ? { id } : { error: { code: 'no_such_number', vars: { n: ref.n } } };
  }
  const hit = people.find((m) => m.username === ref.username);
  return hit ? { id: hit.userId } : { error: { code: 'unknown_user', vars: { who: `@${ref.username}` } } };
}

// --- the ledger ------------------------------------------------------------------------

/**
 * Records an expense or a settlement → { row, duplicate }. The same srcKey in the same pool is the
 * same record: a redelivered update or a double tap returns the row already there.
 */
export async function addExpense({ chatId, kind = 'expense', title = '', amount, payerId, shares, createdBy, srcKey }) {
  const find = () => db.select().from(expenses).where(and(eq(expenses.chatId, chatId), eq(expenses.srcKey, srcKey))).get();
  let lastError;
  for (let attempt = 0; attempt < 5; attempt++) {
    const dup = await find();
    if (dup) return { row: dup, duplicate: true };
    const top = await db.select().from(expenses).where(eq(expenses.chatId, chatId)).orderBy(desc(expenses.no)).limit(1).get();
    try {
      const [row] = await db.insert(expenses).values({
        chatId, no: (top?.no ?? 0) + 1, kind, title, amount, payerId, shares, createdBy, createdAt: now(), srcKey,
      }).returning();
      return { row, duplicate: false };
    } catch (e) {
      lastError = e; // a concurrent insert took the number: try the next one
    }
  }
  throw lastError;
}

export const getExpense = (chatId, no) =>
  db.select().from(expenses).where(and(eq(expenses.chatId, chatId), eq(expenses.no, no))).get();

/** The newest live rows first. */
export const recentExpenses = (chatId, limit, offset = 0) =>
  db.select().from(expenses).where(and(eq(expenses.chatId, chatId), isNull(expenses.deletedAt)))
    .orderBy(desc(expenses.no)).limit(limit).offset(offset).all();

export const liveCount = (chatId) => db.$count(expenses, and(eq(expenses.chatId, chatId), isNull(expenses.deletedAt)));

/** The newest live row, for a bare /undo. */
export async function lastLive(chatId) {
  return (await recentExpenses(chatId, 1))[0] ?? null;
}

/** Marks a row undone → the row, or null when it was already undone (or doesn't exist). */
export async function undoExpense(chatId, no, by) {
  const [row] = await db.update(expenses).set({ deletedAt: now(), deletedBy: by })
    .where(and(eq(expenses.chatId, chatId), eq(expenses.no, no), isNull(expenses.deletedAt))).returning();
  return row ?? null;
}

/** Brings an undone row back → the row, or null when it wasn't undone. */
export async function restoreExpense(chatId, no) {
  const [row] = await db.update(expenses).set({ deletedAt: null, deletedBy: null })
    .where(and(eq(expenses.chatId, chatId), eq(expenses.no, no), isNotNull(expenses.deletedAt))).returning();
  return row ?? null;
}

/**
 * Everything a balance screen shows: the pool, everyone who ever took part (by id), each one's net
 * balance, and the payments that would settle them (simplified, and pair by pair).
 */
export async function poolState(chatId) {
  const [pool, people, rows] = await Promise.all([
    getPool(chatId),
    allMembers(chatId),
    db.select().from(expenses).where(and(eq(expenses.chatId, chatId), isNull(expenses.deletedAt))).all(),
  ]);
  const net = balancesOf(rows);
  return {
    pool,
    people: new Map(people.map((m) => [m.userId, m])),
    active: people.filter((m) => m.active).sort((a, b) => a.id - b.id),
    net,
    simple: simplify(net),
    direct: directDebts(rows),
    count: rows.length,
  };
}

// --- drafts ----------------------------------------------------------------------------

export const getDraft = (id) => db.select().from(drafts).where(eq(drafts.id, id)).get();

export const getDraftByMsg = (chatId, msgId) =>
  db.select().from(drafts).where(and(eq(drafts.chatId, chatId), eq(drafts.msgId, msgId))).get();

/** Opens an expense card's draft → the row, or null when this command was already seen. */
export async function createDraft(values) {
  await db.delete(drafts).where(lt(drafts.createdAt, now() - DRAFT_TTL_SEC)).run();
  const [row] = await db.insert(drafts).values({ ...values, createdAt: now() }).onConflictDoNothing().returning();
  return row ?? null;
}

export const updateDraft = (id, patch) => db.update(drafts).set(patch).where(eq(drafts.id, id)).run();
export const deleteDraft = (id) => db.delete(drafts).where(eq(drafts.id, id)).run();
