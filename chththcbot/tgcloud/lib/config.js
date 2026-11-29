// Edit these to configure the bot.

// The bot's username (no @), for deep links. If @BotFather refuses the handle, change it here and
// in hub/kit/src/auth.js (AUTH_BOT_USERNAME) once.
export const BOT_USERNAME = 'chththcbot';

// Telegram user ids of the bot's admins (they get the ⭐ tip notices). Prefer the shared CHTH
// list from hub_secrets.js (CI writes CHTH_ADMIN_IDS); fall back to the merged defaults.
import { ADMIN_IDS as HUB_ADMINS } from './hub_secrets.js';
export const ADMIN_IDS = Array.isArray(HUB_ADMINS) && HUB_ADMINS.length
  ? HUB_ADMINS
  : [6330862227, 8028710032];

// Public source code for this bot (ℹ️ About).
export const SOURCE_URL = 'https://github.com/chethober/bots/tree/main/chththcbot';

// Where people manage their account in a browser, and the Shop Mini App the bot can launch.
export const ID_WEB_URL = 'https://id.chth.wtf';
export const SHOP_URL = 'https://chth.shop';

// What a start parameter may look like (Telegram allows 64 characters of A-Z a-z 0-9 _ -). The
// part after the prefix is an opaque token owned by CHTH ID; it must fit a callback's 64 bytes
// together with its `ap:<kind>:<y|n>:` or `ox:<bits>:` head.
export const START_PARAM = /^(login|link|merge|optin|ord)_([A-Za-z0-9_-]{6,52})$/;

// A scope is an opaque name from CHTH ID (shop_buyer, cafetx_<ref>, …). `mute:` + scope must fit
// a callback's 64 bytes.
export const SCOPE = /^[a-z][a-z0-9_]{1,40}$/;

// A session's public handle from CHTH ID. `rv:` + handle must fit a callback's 64 bytes.
export const SESSION_ID = /^[A-Za-z0-9_-]{4,40}$/;

// Most rows listed in 🔔 Notifications and 📱 Devices (Telegram allows 100 buttons per message).
export const MAX_ROWS = 24;
export const MAX_SESSIONS = 12;
