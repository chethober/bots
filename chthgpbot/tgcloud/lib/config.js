// Edit these to configure the bot.

// The bot's username (no @), for deep links and the 🤖 More bots list. Commands addressed to
// another bot (/add@other_bot) are ignored.
export const BOT_USERNAME = 'chthgpbot';

// Telegram user ids of the bot's admins (they get the ⭐ tip notices). Prefer the shared CHTH
// list from hub_secrets.js (CI writes CHTH_ADMIN_IDS); fall back to the merged defaults.
import { ADMIN_IDS as HUB_ADMINS } from './hub_secrets.js';
export const ADMIN_IDS = Array.isArray(HUB_ADMINS) && HUB_ADMINS.length
  ? HUB_ADMINS
  : [6330862227, 8028710032];

// Most active members in one pool. The 👥 Choose people keyboard shows them all, and Telegram
// allows 100 buttons per message.
export const MAX_MEMBERS = 40;

// Longest expense description kept (longer text is cut), and the longest currency label.
export const MAX_TITLE = 80;
export const MAX_CURRENCY = 8;

// An unfinished expense card (👥 / ⚖️ / 💳 still open) is dropped after this long.
export const DRAFT_TTL_SEC = 24 * 60 * 60;

// Expenses per page in 🧾 Recent.
export const PAGE_SIZE = 8;

// Groups listed in the private chat's 💰 My balances.
export const MAX_POOLS = 20;

// Shared lists and notes per group, and the size of what they hold.
export const MAX_LISTS = 20;
export const MAX_ITEMS = 60;
export const ITEM_MAX = 100;
export const MAX_NOTES = 50;
export const NOTE_MAX = 2000;

// Welcome text and rules (characters).
export const WELCOME_MAX = 500;
export const RULES_MAX = 2000;

// Quiet moderation: anti-flood counts messages in this window, and the mute it gives; a newcomer
// behind the join gate has this long to tap the button before being removed.
export const FLOOD_WINDOW_SEC = 10;
export const FLOOD_MUTE_SEC = 300;
export const GATE_SEC = 300;
// Warnings before a mute can be set between 1 and this; mutes last at most MAX_MUTE_SEC.
export const MAX_WARN_LIMIT = 10;
export const MAX_MUTE_SEC = 366 * 24 * 60 * 60;
export const LOG_PAGE = 8;

// Public source code for this bot (ℹ️ About).
export const SOURCE_URL = 'https://github.com/chethober/bots/tree/main/chthgpbot';

// Open events (RSVP cards) per group.
export const MAX_EVENTS = 20;
