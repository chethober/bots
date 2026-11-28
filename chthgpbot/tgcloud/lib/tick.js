// The work nothing triggers by itself. It runs at the start of every update (runDue) and from
// endpoints/tick.js, which a scheduled GitHub workflow calls every 5 minutes (tickAll): due
// reminders, timed unlocks, newcomers who ran out of time, quiet hours, and housekeeping.

import { db } from 'sdk';
import { and, eq } from 'sdk/db';
import { pools } from '../schema.js';
import { expireGate } from './gate.js';
import { prune } from './guard.js';
import { autoUnlock, syncQuiet } from './lock.js';
import { fireDue } from './reminders.js';

const HANDLERS = {
  unlock: (row, pool) => autoUnlock(row.chatId, pool),
  gate: expireGate,
};

export const runDue = () => fireDue(HANDLERS);

export async function tickAll() {
  const reminders = await runDue();
  const quiet = await db.select().from(pools).where(and(eq(pools.quietOn, 1), eq(pools.active, 1))).all();
  for (const pool of quiet) await syncQuiet(pool);
  await prune();
  return { reminders, quietChats: quiet.length };
}
