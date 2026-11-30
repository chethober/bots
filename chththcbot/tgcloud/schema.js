import { table, integer, text } from 'sdk/db';

// Privacy note: this bot is a thin front for CHTH ID (id.chth.wtf), which owns accounts, sessions
// and notification choices. Here only the following is kept: the language a person picked, the
// ids of the bot's own messages (clean chat), a row per private chat (Telegram id, when it first
// wrote, whether it blocked the bot), counters of what happened (numbers, no people), and the ids
// of hub commands that already ran. Phone numbers, emails, sign-in requests, match codes and
// notification choices are never stored here: they pass through to CHTH ID. Keep the privacy text
// in lib/strings.js (about) in sync with this file.

// Key/value settings: language choices, clean-chat message ids.
export const settings = table('settings', {
  key:   text('key').primaryKey(),
  value: text('value'),
});

// One row per private chat, for the hub's user count and so a blocked chat is not retried.
export const users = table('users', {
  userId:    integer('user_id').primaryKey(),
  firstSeen: integer('first_seen').notNull(),
  blocked:   integer('blocked').notNull().default(0),
});

// Named counters (approved, denied, muted, …) for the hub's metrics. Numbers only.
export const counters = table('counters', {
  name:  text('name').primaryKey(),
  value: integer('value').notNull().default(0),
});

// Commands from the CHTH hub that already ran (lib/hub_admin.js), so a redelivered update can't
// run one twice. Rows are pruned once a command is too old to be accepted anyway.
export const hubCommands = table('hub_commands', {
  id: text('id').primaryKey(),
  at: integer('at').notNull(),
});
