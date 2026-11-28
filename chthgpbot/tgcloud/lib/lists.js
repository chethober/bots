// Shared lists (grocery, packing, watchlist…) with tick-off buttons, and short named notes.

import { db } from 'sdk';
import { and, asc, eq } from 'sdk/db';
import { listItems, lists, notes } from '../schema.js';
import { ITEM_MAX, MAX_ITEMS, MAX_LISTS, MAX_NOTES, NOTE_MAX } from './config.js';
import { clip, esc, now } from './util.js';

const NAME_MAX = 30;
const keyOf = (raw) => clip(String(raw ?? '').trim().toLowerCase().replace(/^#/, ''), NAME_MAX);

const getList = (chatId, name) => db.select().from(lists).where(and(eq(lists.chatId, chatId), eq(lists.name, name))).get();
const itemsOf = (listId) => db.select().from(listItems).where(eq(listItems.listId, listId)).orderBy(asc(listItems.id)).all();

export function listCard(tr, list, items) {
  const done = items.filter((i) => i.done).length;
  const body = items.length
    ? items.map((it, i) => `${it.done ? '☑' : '☐'} ${i + 1}. ${it.done ? `<s>${esc(it.text)}</s>` : esc(it.text)}`).join('\n')
    : tr('list_empty');
  const text = `📝 <b>${esc(list.title)}</b>${items.length ? ` · ${done}/${items.length}` : ''}\n\n${body}`;
  const buttons = items.map((it, i) => ({ text: `${it.done ? '☑' : '☐'} ${i + 1}`, callback_data: `l:${list.id}:t:${it.id}` }));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push(buttons.slice(i, i + 5));
  if (done) rows.push([{ text: `🧹 ${tr('btn_clear_done')}`, callback_data: `l:${list.id}:c` }]);
  return { text, reply_markup: { inline_keyboard: rows } };
}

/** Splits "milk, eggs; bread" or one item per line. */
export const parseItems = (raw) =>
  String(raw ?? '').split(/[\n,;،؛]/).map((s) => clip(s.trim(), ITEM_MAX)).filter(Boolean);

async function showList(ctx, list) {
  const card = listCard(ctx.t, list, await itemsOf(list.id));
  await ctx.say(card.text, { reply_markup: card.reply_markup });
}

export async function cmdList(ctx) {
  const m = /^(\S+)\s*([\s\S]*)$/.exec(ctx.args.trim());
  if (!m) return cmdLists(ctx);
  const name = keyOf(m[1]);
  const adding = parseItems(m[2]);
  let list = await getList(ctx.chatId, name);
  if (!list) {
    if (!adding.length) return ctx.reply(ctx.t('list_unknown', { name: esc(name) }));
    if ((await db.$count(lists, eq(lists.chatId, ctx.chatId))) >= MAX_LISTS) return ctx.reply(ctx.t('err_list_limit', { max: MAX_LISTS }));
    const rows = await db.insert(lists).values({
      chatId: ctx.chatId, name, title: clip(m[1].replace(/^#/, ''), NAME_MAX), createdBy: ctx.actor().id, createdAt: now(),
    }).onConflictDoNothing().returning();
    list = rows[0] ?? await getList(ctx.chatId, name);
  }
  if (adding.length) {
    const have = await db.$count(listItems, eq(listItems.listId, list.id));
    const room = Math.max(0, MAX_ITEMS - have);
    const take = adding.slice(0, room);
    if (take.length) {
      await db.insert(listItems).values(take.map((text) => ({ listId: list.id, text, addedBy: ctx.actor().id, createdAt: now() }))).run();
    }
    if (take.length < adding.length) await ctx.reply(ctx.t('err_items_limit', { max: MAX_ITEMS }));
  }
  await showList(ctx, list);
}

export async function cmdLists(ctx) {
  const all = await db.select().from(lists).where(eq(lists.chatId, ctx.chatId)).orderBy(asc(lists.id)).all();
  if (!all.length) return ctx.reply(ctx.t('lists_empty'));
  const lines = [];
  for (const l of all) {
    const items = await itemsOf(l.id);
    lines.push(`📝 <b>${esc(l.title)}</b> · ${items.filter((i) => i.done).length}/${items.length}`);
  }
  await ctx.reply(`${ctx.t('lists_head')}\n${lines.join('\n')}`, {
    reply_markup: { inline_keyboard: all.slice(0, 20).map((l) => [{ text: `📝 ${l.title}`, callback_data: `l:${l.id}:v` }]) },
  });
}

async function mayEditList(ctx, list) {
  return list.createdBy === ctx.actor().id || (await ctx.isAdmin());
}

export async function cmdDelList(ctx) {
  const list = await getList(ctx.chatId, keyOf(ctx.args.split(/\s+/)[0]));
  if (!list) return ctx.reply(ctx.t('list_unknown', { name: esc(keyOf(ctx.args)) }));
  if (!(await mayEditList(ctx, list))) return ctx.reply(ctx.t('err_list_owner'));
  await db.delete(listItems).where(eq(listItems.listId, list.id)).run();
  await db.delete(lists).where(eq(lists.id, list.id)).run();
  await ctx.reply(ctx.t('list_deleted', { name: esc(list.title) }));
}

/** /rmitem grocery 3 */
export async function cmdRmItem(ctx) {
  const [rawName, rawNo] = ctx.args.trim().split(/\s+/);
  const list = rawName ? await getList(ctx.chatId, keyOf(rawName)) : null;
  const no = Number(rawNo);
  if (!list || !Number.isInteger(no) || no < 1) return ctx.reply(ctx.t('rmitem_usage'));
  const item = (await itemsOf(list.id))[no - 1];
  if (!item) return ctx.reply(ctx.t('rmitem_usage'));
  await db.delete(listItems).where(eq(listItems.id, item.id)).run();
  await showList(ctx, list);
}

/** Ticks, un-ticks, clears or reopens a list card. → the key of a toast (or null: just redraw). */
export async function listButton(ctx, listId, action, itemId) {
  const list = await db.select().from(lists).where(eq(lists.id, listId)).get();
  if (!list || list.chatId !== ctx.chatId) return { toast: 'toast_gone' };
  if (action === 't') {
    const item = await db.select().from(listItems).where(eq(listItems.id, itemId)).get();
    if (item && item.listId === list.id) await db.update(listItems).set({ done: item.done ? 0 : 1 }).where(eq(listItems.id, item.id)).run();
  } else if (action === 'c') {
    await db.delete(listItems).where(and(eq(listItems.listId, list.id), eq(listItems.done, 1))).run();
  } else if (action === 'v') {
    const card = listCard(ctx.t, list, await itemsOf(list.id));
    await ctx.say(card.text, { reply_markup: card.reply_markup });
    return { toast: null, stay: true };
  }
  return { toast: null, card: listCard(ctx.t, list, await itemsOf(list.id)) };
}

// --- notes ---------------------------------------------------------------------------------

export async function cmdNote(ctx) {
  const m = /^(\S+)\s*([\s\S]*)$/.exec(ctx.args.trim());
  if (!m) return cmdNotes(ctx);
  const name = keyOf(m[1]);
  const body = clip(m[2].trim(), NOTE_MAX);
  const row = await db.select().from(notes).where(and(eq(notes.chatId, ctx.chatId), eq(notes.name, name))).get();
  if (!body) {
    if (!row) return ctx.reply(ctx.t('note_unknown', { name: esc(name) }));
    return ctx.reply(`📌 <b>${esc(row.name)}</b>\n${esc(row.text)}`);
  }
  if (row && row.createdBy !== ctx.actor().id && !(await ctx.isAdmin())) return ctx.reply(ctx.t('err_note_owner'));
  if (!row && (await db.$count(notes, eq(notes.chatId, ctx.chatId))) >= MAX_NOTES) return ctx.reply(ctx.t('err_note_limit', { max: MAX_NOTES }));
  await db.insert(notes).values({ chatId: ctx.chatId, name, text: body, createdBy: ctx.actor().id, updatedAt: now() })
    .onConflictDoUpdate({ target: [notes.chatId, notes.name], set: { text: body, updatedAt: now() } }).run();
  await ctx.reply(ctx.t('note_saved', { name: esc(name) }));
}

export async function cmdNotes(ctx) {
  const all = await db.select().from(notes).where(eq(notes.chatId, ctx.chatId)).orderBy(asc(notes.name)).all();
  if (!all.length) return ctx.reply(ctx.t('notes_empty'));
  await ctx.reply(`${ctx.t('notes_head')}\n${all.map((n) => `📌 <code>${esc(n.name)}</code>`).join('  ')}`);
}

export async function cmdDelNote(ctx) {
  const name = keyOf(ctx.args.split(/\s+/)[0]);
  const row = await db.select().from(notes).where(and(eq(notes.chatId, ctx.chatId), eq(notes.name, name))).get();
  if (!row) return ctx.reply(ctx.t('note_unknown', { name: esc(name) }));
  if (row.createdBy !== ctx.actor().id && !(await ctx.isAdmin())) return ctx.reply(ctx.t('err_note_owner'));
  await db.delete(notes).where(eq(notes.id, row.id)).run();
  await ctx.reply(ctx.t('note_deleted', { name: esc(name) }));
}

