// Key/value settings stored in the `settings` table. Every setting is a convenience (language
// choice, clean-chat message ids): without the database a read is "not set" and a write is dropped.

import { db } from 'sdk';
import { eq } from 'sdk/db';
import { settings } from '../schema.js';
import { optionalDb } from './util.js';

export async function getSetting(key) {
  return optionalDb('getSetting', async () => {
    const row = await db.select().from(settings).where(eq(settings.key, key)).get();
    return row?.value ?? null;
  });
}

export async function saveSetting(key, value) {
  await optionalDb('saveSetting', () => db.insert(settings).values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } }).run());
}
