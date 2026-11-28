import { table, integer, text, json, index, uniqueIndex } from 'sdk/db';

// Privacy note: what the bot keeps is what a group already shows or asked it to keep: the people
// who joined (Telegram id, first name, @username), expenses (description, amount, payer, shares),
// event titles and in/out/maybe answers, reminder texts and birthdays, list items, notes, the
// welcome text and rules, the warnings and mutes admins gave (each with who recorded it), and
// member reports (ids and the reporter's reason, not the reported text). Polls are Telegram's own
// and aren't stored. Message text is read only to run commands, to look for links when the link
// filter is on, and to count messages per person when anti-flood is on (a counter, no text);
// with cleanup tracking on, message ids (never text) are kept for 48 hours. Keep the privacy text
// in lib/strings_core.js (about) in sync with this file.
// Amounts are integers in minor units (cents). Timestamps are plain unix seconds.

// Key/value settings: language choices, clean-chat message ids.
export const settings = table('settings', {
  key:   text('key').primaryKey(),
  value: text('value'),
});

// One row per Telegram group or supergroup the bot is in, keyed by the chat's id (it follows the
// group when Telegram upgrades it to a supergroup): the group's language, time zone and expense
// currency. Its expense pool is the members, expenses and drafts below.
export const pools = table('pools', {
  chatId:    integer('chat_id').primaryKey(),
  title:     text('title'),
  type:      text('type'),
  locale:    text('locale').notNull().default('en'),     // the language the bot speaks in this group
  currency:  text('currency').notNull().default(''),     // label shown after amounts ('' = none)
  decimals:  integer('decimals').notNull().default(2),   // minor units per major: 10^decimals
  tzMin:     integer('tz_min').notNull().default(0),     // the group's UTC offset in minutes, for reminders
  // Welcome and rules (lib/welcome.js).
  welcomeOn: integer('welcome_on').notNull().default(0),
  welcome:   text('welcome'),                            // custom welcome text ({name}, {title}); null = the default
  rules:     text('rules'),
  welcomeMsg: integer('welcome_msg'),                    // the last welcome message, replaced by the next
  // Quiet moderation (lib/guard.js); every switch is off until an admin turns it on.
  linkMode:  integer('link_mode').notNull().default(0),  // 0 off | 1 delete links | 2 delete and warn
  floodLimit: integer('flood_limit').notNull().default(0), // messages in FLOOD_WINDOW_SEC before a mute (0 = off)
  warnLimit: integer('warn_limit').notNull().default(3), // warnings that lead to a mute
  muteMin:   integer('mute_min').notNull().default(1440), // how long that mute lasts
  joinGate:  integer('join_gate').notNull().default(0),  // newcomers must prove they are people: 0 off | 1 tap a button | 2 answer a sum
  fwdMode:   integer('fwd_mode').notNull().default(0),   // 1 = forwarded messages from non-admins are deleted
  mediaBlock: integer('media_block').notNull().default(0), // bitmask of media types non-admins can't post (lib/guard.js MEDIA)
  trackIds:  integer('track_ids').notNull().default(0),  // 1 = remember message ids for 48 h, so /purge can clean up one person
  locked:    integer('locked').notNull().default(0),     // 1 while the chat is admins-only (/lock or quiet hours)
  lockBy:    text('lock_by').notNull().default(''),      // '' | 'admin' | 'quiet': who locked it; only a quiet lock ends by itself
  savedPerms: text('saved_perms'),                       // the chat's permissions (JSON) from before the lock
  quietOn:   integer('quiet_on').notNull().default(0),   // night quiet hours: the chat is locked between quietFrom and quietTo
  quietFrom: integer('quiet_from').notNull().default(1380), // minutes after midnight, in the group's time (23:00)
  quietTo:   integer('quiet_to').notNull().default(420), // (07:00)
  quietSkip: integer('quiet_skip').notNull().default(0), // an admin unlocked the chat: no quiet lock until this time
  logChat:   integer('log_chat'),                        // where admin actions are logged (an admin's DM, or this chat)
  logThread: integer('log_thread').notNull().default(0), // …and in which topic (a private admin topic)
  active:    integer('active').notNull().default(1),     // 0 once the bot was removed from the chat
  createdBy: integer('created_by'),
  createdAt: integer('created_at').notNull(),
});

// People in a pool. `active` decides who is in the next "everyone" split; a member who left
// stays here, so their balance and the old expenses keep their name.
export const members = table('members', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  chatId:   integer('chat_id').notNull(),                // → pools.chatId (not enforced)
  userId:   integer('user_id').notNull(),
  name:     text('name'),                                // Telegram first name (and last), refreshed on use
  username: text('username'),                            // lowercase, without the @
  active:   integer('active').notNull().default(1),
  joinedAt: integer('joined_at').notNull(),
}, (t) => ({
  chatUser: uniqueIndex('uidx_members_chat_user').on(t.chatId, t.userId),
  userIdx:  index('idx_members_user').on(t.userId, t.active),
}));

// The ledger. kind 'expense': `payerId` paid `amount`, split as `shares` ([[userId, amount], …],
// adding up to the amount). kind 'settle': `payerId` paid `shares[0]` back. Undone rows are kept
// with deletedAt set, so /undo can be undone and balances can be audited. `no` is the number
// people see (#12), per pool. `srcKey` makes a redelivered update add nothing twice.
export const expenses = table('expenses', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  chatId:    integer('chat_id').notNull(),
  no:        integer('no').notNull(),
  kind:      text('kind').notNull().default('expense'),  // 'expense' | 'settle'
  title:     text('title').notNull().default(''),
  amount:    integer('amount').notNull(),
  payerId:   integer('payer_id').notNull(),
  shares:    json('shares').notNull(),
  createdBy: integer('created_by').notNull(),
  createdAt: integer('created_at').notNull(),
  deletedAt: integer('deleted_at'),
  deletedBy: integer('deleted_by'),
  srcKey:    text('src_key').notNull(),                  // 'm:<message id>' | 'd:<draft id>' | 'q:<callback id>'
}, (t) => ({
  noIdx:    uniqueIndex('uidx_expenses_chat_no').on(t.chatId, t.no),
  srcIdx:   uniqueIndex('uidx_expenses_chat_src').on(t.chatId, t.srcKey),
  liveIdx:  index('idx_expenses_chat_live').on(t.chatId, t.deletedAt),
  createdIdx: index('idx_expenses_created').on(t.createdAt),
}));

// An expense card that is still open: someone typed /add and is choosing the split. Dropped once
// it is added or cancelled, or after DRAFT_TTL_SEC.
// mode: 'equal' (everyone) | 'pick' (the people in `picks`) | 'custom' (waiting for a reply with
// the shares; `roster` numbers the people the reply may name as #1, #2…) | 'payer' (choosing who paid).
export const drafts = table('drafts', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  chatId:   integer('chat_id').notNull(),
  threadId: integer('thread_id').notNull().default(0),
  userId:   integer('user_id').notNull(),                // who typed /add: only they can change the card
  title:    text('title').notNull().default(''),
  amount:   integer('amount').notNull(),
  payerId:  integer('payer_id').notNull(),
  mode:     text('mode').notNull().default('equal'),
  picks:    json('picks'),                               // user ids ticked in 'pick' mode
  roster:   json('roster'),                              // user ids numbered in 'custom' mode
  msgId:    integer('msg_id'),                           // the card's message
  srcKey:   text('src_key').notNull(),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  srcIdx: uniqueIndex('uidx_drafts_chat_src').on(t.chatId, t.srcKey),
  msgIdx: index('idx_drafts_chat_msg').on(t.chatId, t.msgId),
  createdIdx: index('idx_drafts_created').on(t.createdAt),
}));

// An event people answer: /event Pizza night | Friday 8pm. One message lists who is in, out or
// maybe; `msgId` is that message, edited on every answer. `no` is the number people see, per chat.
export const events = table('events', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  chatId:    integer('chat_id').notNull(),
  threadId:  integer('thread_id').notNull().default(0),
  no:        integer('no').notNull(),
  title:     text('title').notNull(),
  whenText:  text('when_text').notNull().default(''),    // free text as typed ("Friday 8pm")
  createdBy: integer('created_by').notNull(),
  createdAt: integer('created_at').notNull(),
  closedAt:  integer('closed_at'),                       // set by /endevent: the card stops taking answers
  msgId:     integer('msg_id'),
  srcKey:    text('src_key').notNull(),                  // 'm:<message id>': a redelivered /event adds nothing twice
}, (t) => ({
  noIdx:  uniqueIndex('uidx_events_chat_no').on(t.chatId, t.no),
  srcIdx: uniqueIndex('uidx_events_chat_src').on(t.chatId, t.srcKey),
  openIdx: index('idx_events_chat_open').on(t.chatId, t.closedAt),
}));

// Who answered an event: one row per person, changed in place when they change their mind.
export const rsvps = table('rsvps', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  eventId:   integer('event_id').notNull(),              // → events.id (not enforced)
  userId:    integer('user_id').notNull(),
  name:      text('name'),
  username:  text('username'),
  answer:    text('answer').notNull(),                   // 'in' | 'out' | 'maybe'
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  eventUser: uniqueIndex('uidx_rsvps_event_user').on(t.eventId, t.userId),
}));

// Reminders and birthdays. Nothing runs on its own (tgcloud has no cron): due rows are sent by
// lib/reminders.js at the start of every update and by endpoints/tick.js, which a scheduled
// GitHub workflow calls every 5 minutes. A birthday (kind 'birthday', repeat 'yearly') moves to
// next year's date once sent; a plain reminder is marked with firedAt.
export const reminders = table('reminders', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  chatId:    integer('chat_id').notNull(),
  threadId:  integer('thread_id').notNull().default(0),
  kind:      text('kind').notNull().default('reminder'), // 'reminder' | 'birthday' | 'unlock' (end of a timed /lock) | 'gate' (a newcomer's deadline)
  text:      text('text').notNull(),                     // what to say (a birthday: the name; a gate: the newcomer's user id)
  dueAt:     integer('due_at').notNull(),
  repeat:    text('repeat').notNull().default(''),       // '' | 'yearly'
  month:     integer('month'),                           // birthdays: the date to repeat on
  day:       integer('day'),
  createdBy: integer('created_by').notNull(),
  createdAt: integer('created_at').notNull(),
  firedAt:   integer('fired_at'),
  srcKey:    text('src_key').notNull(),
}, (t) => ({
  srcIdx: uniqueIndex('uidx_reminders_chat_src').on(t.chatId, t.srcKey),
  dueIdx: index('idx_reminders_due').on(t.firedAt, t.dueAt),
  chatIdx: index('idx_reminders_chat').on(t.chatId, t.firedAt),
}));

// Active warnings. At the pool's warnLimit they are cleared and the person is muted; /unwarn and
// /resetwarns clear them sooner. The log below keeps the history either way.
export const warns = table('warns', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  chatId:    integer('chat_id').notNull(),
  userId:    integer('user_id').notNull(),
  reason:    text('reason').notNull().default(''),
  byId:      integer('by_id').notNull(),                 // the admin (0 = the bot's own filters)
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  userIdx: index('idx_warns_chat_user').on(t.chatId, t.userId),
}));

// What moderation did, newest last: /warns shows a person's part of it.
// kind: warn | unwarn | reset | mute | laddermute (the mute at the warning limit) | unmute | kick | lock |
// unlock | purge | link | flood | gate | report
export const modlog = table('modlog', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  chatId:    integer('chat_id').notNull(),
  userId:    integer('user_id').notNull().default(0),    // 0 = the whole chat (lock, unlock)
  userName:  text('user_name'),
  kind:      text('kind').notNull(),
  reason:    text('reason').notNull().default(''),
  byId:      integer('by_id').notNull().default(0),
  byName:    text('by_name'),
  until:     integer('until'),                           // mutes and locks: when they end
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  userIdx: index('idx_modlog_chat_user').on(t.chatId, t.userId),
  createdIdx: index('idx_modlog_created').on(t.createdAt),
}));

// Member reports (/report on a message): the admins review them from the buttons on the report
// card (delete the message, warn, mute, dismiss).
export const reports = table('reports', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  chatId:     integer('chat_id').notNull(),
  targetId:   integer('target_id').notNull(),            // who wrote the reported message
  targetName: text('target_name'),
  msgId:      integer('msg_id').notNull(),               // the reported message
  threadId:   integer('thread_id').notNull().default(0),
  reporterId: integer('reporter_id').notNull(),
  reporterName: text('reporter_name'),
  reason:     text('reason').notNull().default(''),
  status:     text('status').notNull().default('open'),  // 'open' | 'done'
  action:     text('action'),                            // what the admin did: delete | warn | mute | dismiss
  handledBy:  integer('handled_by'),
  createdAt:  integer('created_at').notNull(),
  srcKey:     text('src_key').notNull(),
}, (t) => ({
  srcIdx:  uniqueIndex('uidx_reports_chat_src').on(t.chatId, t.srcKey),
  openIdx: index('idx_reports_chat_status').on(t.chatId, t.status),
}));

// Message ids of recent posts, only while a chat has cleanup tracking on: /purge deletes one
// person's last N. No text is kept, and rows older than Telegram lets a bot delete are dropped.
export const msgLog = table('msg_log', {
  id:     integer('id').primaryKey({ autoIncrement: true }),
  chatId: integer('chat_id').notNull(),
  userId: integer('user_id').notNull(),
  msgId:  integer('msg_id').notNull(),
  at:     integer('at').notNull(),
}, (t) => ({
  userIdx: index('idx_msg_log_chat_user').on(t.chatId, t.userId),
  atIdx:   index('idx_msg_log_at').on(t.at),
}));

// Anti-flood counters: one row per person and chat, a window of messages (lib/guard.js).
export const flood = table('flood', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  chatId:   integer('chat_id').notNull(),
  userId:   integer('user_id').notNull(),
  windowAt: integer('window_at').notNull(),
  count:    integer('count').notNull().default(0),
}, (t) => ({
  chatUser: uniqueIndex('uidx_flood_chat_user').on(t.chatId, t.userId),
}));

// Shared lists (grocery, packing, watchlist…): a name per chat, items with a tick.
export const lists = table('lists', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  chatId:    integer('chat_id').notNull(),
  name:      text('name').notNull(),                     // lowercase key: /list grocery
  title:     text('title').notNull(),                    // as first typed ("Grocery")
  createdBy: integer('created_by').notNull(),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  nameIdx: uniqueIndex('uidx_lists_chat_name').on(t.chatId, t.name),
}));

export const listItems = table('list_items', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  listId:    integer('list_id').notNull(),               // → lists.id (not enforced)
  text:      text('text').notNull(),
  done:      integer('done').notNull().default(0),
  addedBy:   integer('added_by').notNull(),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  listIdx: index('idx_list_items_list').on(t.listId, t.done),
}));

// Notes: a short text kept under a name (/note wifi The password is …).
export const notes = table('notes', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  chatId:    integer('chat_id').notNull(),
  name:      text('name').notNull(),                     // lowercase key
  text:      text('text').notNull(),
  createdBy: integer('created_by').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  nameIdx: uniqueIndex('uidx_notes_chat_name').on(t.chatId, t.name),
}));

// Commands from the CHTH hub that already ran (lib/hub_admin.js), so a redelivered update can't
// run one twice. Rows are pruned once a command is too old to be accepted anyway.
export const hubCommands = table('hub_commands', {
  id: text('id').primaryKey(),
  at: integer('at').notNull(),
});
