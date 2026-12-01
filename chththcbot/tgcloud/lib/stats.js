// Counters and the private-chat roster behind the hub's numbers. Only counts: no names or ids
// beyond the Telegram id of a chat that wrote to the bot. Writes never throw (the numbers are
// lost without the database, nothing else is); the hub's reads do, so an admin sees an error
// rather than zeros.

import { db } from 'sdk';
import { eq } from 'sdk/db';
import { counters, users } from '../schema.js';
import { now, optionalDb } from './util.js';

export const COUNTERS = ['approved', 'denied', 'linked', 'merged', 'optins', 'muted', 'unmuted', 'revoked', 'phones', 'delivered', 'failed', 'blocked'];

/** Adds `by` to a named counter. A lost increment is fine, so this never throws. */
export async function bump(name, by = 1) {
  await optionalDb(`bump ${name}`, async () => {
    const row = await db.select().from(counters).where(eq(counters.name, name)).get();
    await db.insert(counters).values({ name, value: (row?.value ?? 0) + by })
      .onConflictDoUpdate({ target: counters.name, set: { value: (row?.value ?? 0) + by } }).run();
  });
}

export async function counterValues() {
  const rows = await db.select().from(counters).all();
  const out = Object.fromEntries(COUNTERS.map((k) => [k, 0]));
  for (const r of rows) out[r.name] = Number(r.value) || 0;
  return out;
}

/** Remembers a private chat; clears its blocked flag when the person writes again. */
export async function touchUser(userId) {
  await optionalDb('touchUser', async () => {
    const row = await db.select().from(users).where(eq(users.userId, userId)).get();
    if (!row) await db.insert(users).values({ userId, firstSeen: now(), blocked: 0 }).onConflictDoNothing().run();
    else if (row.blocked) await db.update(users).set({ blocked: 0 }).where(eq(users.userId, userId)).run();
  });
}

export async function setBlocked(userId, blocked) {
  await optionalDb('setBlocked', async () => {
    const row = await db.select().from(users).where(eq(users.userId, userId)).get();
    if (!row) {
      await db.insert(users).values({ userId, firstSeen: now(), blocked: blocked ? 1 : 0 }).onConflictDoNothing().run();
      return;
    }
    if (Boolean(row.blocked) !== blocked) await db.update(users).set({ blocked: blocked ? 1 : 0 }).where(eq(users.userId, userId)).run();
  });
}

export async function userTotals() {
  const [all, blocked] = await Promise.all([db.$count(users), db.$count(users, eq(users.blocked, 1))]);
  return { users: Number(all), blocked: Number(blocked) };
}
