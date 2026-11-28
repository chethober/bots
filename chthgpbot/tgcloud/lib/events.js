// Event RSVP: /event Pizza night | Friday 8pm posts a card with ✅ In / ❌ Out / 🤔 Maybe buttons
// that edit the card in place. Everyone's answer is kept (one row each, changed when they change
// their mind), and the card keeps the names.

import { api, db } from 'sdk';
import { and, asc, desc, eq, isNull } from 'sdk/db';
import { events, rsvps } from '../schema.js';
import { nameOfUser } from './chat.js';
import { parseEvent } from './crewparse.js';
import { MAX_EVENTS } from './config.js';
import { esc, now } from './util.js';

const ANSWERS = { i: 'in', o: 'out', m: 'maybe' };

export const getEvent = (id) => db.select().from(events).where(eq(events.id, id)).get();

async function createEvent(ctx, parsed) {
  const srcKey = `m:${ctx.message.message_id}`;
  const dup = await db.select().from(events).where(and(eq(events.chatId, ctx.chatId), eq(events.srcKey, srcKey))).get();
  if (dup) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const last = await db.select().from(events).where(eq(events.chatId, ctx.chatId)).orderBy(desc(events.no)).limit(1).get();
    const rows = await db.insert(events).values({
      chatId: ctx.chatId, threadId: ctx.threadId, no: (last?.no ?? 0) + 1, title: parsed.title, whenText: parsed.when,
      createdBy: ctx.actor().id, createdAt: now(), srcKey,
    }).onConflictDoNothing().returning();
    if (rows[0]) return rows[0];
  }
  return null;
}

const openEvents = (chatId) =>
  db.select().from(events).where(and(eq(events.chatId, chatId), isNull(events.closedAt))).orderBy(asc(events.no)).all();

export function cardText(locale, tr, ev, answers) {
  const group = (key) => answers.filter((a) => a.answer === key);
  const names = (list) => (list.length ? `: ${list.map((a) => esc(a.name || a.username || a.userId)).join(', ')}` : '');
  const yes = group('in');
  const no = group('out');
  const maybe = group('maybe');
  return [
    `📅 <b>${esc(ev.title)}</b> · #${ev.no}${ev.closedAt ? ` · ${tr('event_closed')}` : ''}`,
    ev.whenText ? `🕒 ${esc(ev.whenText)}` : '',
    '',
    `✅ ${tr('rsvp_in')} (${yes.length})${names(yes)}`,
    `❌ ${tr('rsvp_out')} (${no.length})${names(no)}`,
    `🤔 ${tr('rsvp_maybe')} (${maybe.length})${names(maybe)}`,
  ].filter((l, i) => l !== '' || i === 2).join('\n');
}

function cardKeyboard(tr, ev) {
  if (ev.closedAt) return { inline_keyboard: [] };
  return {
    inline_keyboard: [
      [
        { text: `✅ ${tr('rsvp_in')}`, callback_data: `e:${ev.id}:i` },
        { text: `❌ ${tr('rsvp_out')}`, callback_data: `e:${ev.id}:o` },
        { text: `🤔 ${tr('rsvp_maybe')}`, callback_data: `e:${ev.id}:m` },
      ],
      [{ text: `🔒 ${tr('btn_close_event')}`, callback_data: `e:${ev.id}:x` }],
    ],
  };
}

const answersOf = (eventId) => db.select().from(rsvps).where(eq(rsvps.eventId, eventId)).orderBy(asc(rsvps.updatedAt)).all();

export async function cmdEvent(ctx) {
  const parsed = parseEvent(ctx.args);
  if (parsed.error) return ctx.reply(ctx.t(`err_${parsed.error.code}`));
  if ((await openEvents(ctx.chatId)).length >= MAX_EVENTS) return ctx.reply(ctx.t('err_event_limit', { max: MAX_EVENTS }));
  const ev = await createEvent(ctx, parsed);
  if (!ev) return;
  const sent = await ctx.say(cardText(ctx.locale, ctx.t, ev, []), { reply_markup: cardKeyboard(ctx.t, ev) });
  await db.update(events).set({ msgId: sent.message_id }).where(eq(events.id, ev.id)).run();
}

/** Where a message of a group is on Telegram (public link for supergroups; null for plain groups). */
export const messageLink = (chatId, msgId) => (String(chatId).startsWith('-100') ? `https://t.me/c/${String(chatId).slice(4)}/${msgId}` : null);

export async function cmdEvents(ctx) {
  const list = await openEvents(ctx.chatId);
  if (!list.length) return ctx.reply(ctx.t('events_empty'));
  const lines = await Promise.all(list.slice(0, 10).map(async (ev) => {
    const a = await answersOf(ev.id);
    const link = ev.msgId ? messageLink(ctx.chatId, ev.msgId) : null;
    const title = link ? `<a href="${link}">${esc(ev.title)}</a>` : esc(ev.title);
    return `#${ev.no} ${title}${ev.whenText ? ` · ${esc(ev.whenText)}` : ''} · ✅ ${a.filter((x) => x.answer === 'in').length}`;
  }));
  await ctx.reply(`${ctx.t('events_head')}\n${lines.join('\n')}`);
}

async function refreshCard(ctx, ev) {
  if (!ev.msgId) return;
  const answers = await answersOf(ev.id);
  await api.editMessageText({
    chat_id: ev.chatId, message_id: ev.msgId, text: cardText(ctx.locale, ctx.t, ev, answers), parse_mode: 'HTML',
    reply_markup: cardKeyboard(ctx.t, ev),
  }).catch((e) => { if (!/not modified/i.test(e.description ?? '')) console.warn('event card', e.description ?? e.message); });
}

async function closeEvent(ctx, ev) {
  const [closed] = await db.update(events).set({ closedAt: now() }).where(and(eq(events.id, ev.id), isNull(events.closedAt))).returning();
  if (closed) await refreshCard(ctx, closed);
  return closed;
}

export async function cmdEndEvent(ctx) {
  const list = await openEvents(ctx.chatId);
  const no = Number(ctx.args.replace('#', ''));
  const ev = ctx.args ? list.find((e) => e.no === no) : list.at(-1);
  if (!ev) return ctx.reply(ctx.t('events_empty'));
  if (ev.createdBy !== ctx.actor().id && !(await ctx.isAdmin())) return ctx.reply(ctx.t('err_event_owner'));
  await closeEvent(ctx, ev);
  await ctx.reply(ctx.t('event_ended', { title: esc(ev.title) }));
}

/** An In / Out / Maybe / Close tap. → the key of the toast to show. */
export async function eventButton(ctx, id, action) {
  const ev = await getEvent(id);
  if (!ev || ev.chatId !== ctx.chatId) return 'toast_gone';
  if (ev.closedAt) return 'toast_event_closed';
  if (action === 'x') {
    if (ev.createdBy !== ctx.actor().id && !(await ctx.isAdmin())) return 'toast_not_yours';
    await closeEvent(ctx, ev);
    return 'toast_event_ended';
  }
  const answer = ANSWERS[action];
  if (!answer) return 'toast_gone';
  const u = ctx.from;
  await db.insert(rsvps).values({
    eventId: ev.id, userId: u.id, name: nameOfUser(u), username: u.username ?? null, answer, updatedAt: now(),
  }).onConflictDoUpdate({ target: [rsvps.eventId, rsvps.userId], set: { name: nameOfUser(u), username: u.username ?? null, answer, updatedAt: now() } }).run();
  await refreshCard(ctx, ev);
  return `toast_rsvp_${answer}`;
}

