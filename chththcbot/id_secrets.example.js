// Copy to tgcloud/lib/id_secrets.js (git-ignored) to let this bot talk to CHTH ID (id.chth.wtf). CI writes
// id_secrets.js from the repository secrets CHTH_ID_URL (optional) and CHTHTHCBOT_ID_SECRET.
// Leave ID_SECRET empty to switch the bot's sign-in, linking and notification settings off: it then
// answers "temporarily unavailable" and sends nothing to CHTH ID.
export const ID_URL = 'https://id.chth.wtf';
export const ID_SECRET = '';  // the HMAC secret shared with CHTH ID (its source "chththcbot")
