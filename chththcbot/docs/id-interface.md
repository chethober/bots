# chththcbot ⇄ CHTH ID interface

This is the contract between `@chththcbot` (this folder) and `id.chth.wtf` (the chth-id Worker in
`chethober/chth.hub`). The bot has no accounts of its own: CHTH ID owns accounts, sessions,
notification choices and consent. The bot only shows the Telegram side of each step and reports
the person's tap.

The code that makes these calls is `tgcloud/lib/id_client.js`; every call is exercised against a
scripted CHTH ID in `test/flow.mjs` and `test/notify.mjs`.

## Deep links (CHTH ID → Telegram)

`https://t.me/chththcbot?start=<kind>_<token>` where `<token>` matches `[A-Za-z0-9_-]{6,52}`
(the whole parameter must fit Telegram's 64 characters).

| Kind | Opened from | The bot shows |
|---|---|---|
| `login_<token>` | a CHTH site's "Sign in with Telegram" | the site, a short match code, the device, a verified badge for cafés, ✅ Approve / ✖️ Deny |
| `link_<token>` | a Google-signed-in account choosing "Link Telegram" | the account and its sign-ins, ✅ Link / ✖️ Cancel |
| `merge_<token>` | two accounts found for one person | which account is kept, which sites move, ✅ Combine / ✖️ Cancel |
| `optin_<token>` | a café's "Get updates in Telegram" | two checkboxes (order status, offers), **both off**, 💾 Save |
| `ord_<token>` | a guest's order page | "Tracking order N" with Stop and Offers buttons |

Opening a link never changes anything by itself except `ord_`, where opening the link is consent
for that one order's status messages (CHTH ID turns that scope on when it answers `start`; offers
are a separate tap).

## Signing

Every call is `POST {ID_URL}/internal/bot/<name>` with a JSON body, signed like all CHTH product
calls (`tgcloud/lib/chth_hub.js` `signedHeaders`):

```
X-Chth-Source:    chththcbot
X-Chth-Timestamp: <unix seconds>
X-Chth-Signature: hex HMAC-SHA256(secret, "<ts>.POST <path>.<raw body>")
```

`secret` is `CHTHTHCBOT_ID_SECRET` on the bots side and the secret registered for source
`chththcbot` on the CHTH ID side. `<path>` is `/internal/bot/<name>` (no host, no query).

Answers are JSON. A successful call is HTTP 200 with `{ ok: true, … }` (the bot also accepts a
plain 200 JSON object). A refusal is a non-200 status with `{ ok: false, error: '<code>' }`. The
bot treats a network failure, a timeout or an unreadable answer as `unavailable` and says CHTH
ID can't be reached; it never retries a tap on its own.

Error codes the bot words for people: `not_found`, `expired`, `consumed`, `denied`,
`rate_limited` (HTTP 429), `not_linked`, `unavailable`. Anything else is shown as a generic
problem.

`user` is always the Telegram user the bot saw: `{ id, username?, first_name?, last_name?,
language_code? }`. It never contains a phone number or a photo. CHTH ID must trust `user.id` only
because the call is signed.

## Calls (bot → CHTH ID)

### `start` — a person opened a deep link
Body `{ kind: 'login'|'link'|'merge'|'optin'|'ord', token, user }`.
Answer `{ ok: true, kind, … }`. `kind` must equal the requested kind or the bot says the link
isn't valid.

| kind | extra fields |
|---|---|
| `login` | `host` (site), `code` (match code), `device` (e.g. "Chrome on Windows"), `verified` (café verified), `cafe?` |
| `link` | `account` (display name), `identities` (array of strings, e.g. `"Google · a***@gmail.com"`) |
| `merge` | `into` (account kept), `from` (account moving), `sites` (text) |
| `optin` | `cafe`, `tx` (0/1 earlier choice), `promo` (0/1 earlier choice) |
| `ord` | `cafe`, `number` |

`start` is idempotent and must not change notification choices, with one exception: `ord`.

### `approve` — a person tapped Approve, Deny, Link, Combine or Cancel
Body `{ kind: 'login'|'link'|'merge', token, approve: boolean, user }`.
Answer `{ ok: true, host? }` for login, `{ ok: true, account }` for link, `{ ok: true, into }`
for merge. For `approve: false` any `{ ok: true }` is fine.

Login never implies notification consent: CHTH ID must not turn any scope on as part of an
approve.

### `optin` — a person pressed 💾 Save on a café opt-in card
Body `{ token, user, tx: boolean, promo: boolean }`. The bot sends nothing before Save.
Answer `{ ok: true, cafe, tx, promo }` (the saved state, 0/1 or booleans). Both false is valid
and means "nothing on".
CHTH ID turns on `cafetx_<ref>` and `cafepromo_<ref>` for the linked account (a Telegram-only
guest is linked implicitly: opting in from Telegram is the consent).

### `ord` — a person tapped a button on a guest-order card
Body `{ token, user, action: 'stop'|'offers' }`.
`stop` turns this order's `ord_<ref>` scope off. `offers` turns the café's `cafepromo_<ref>` on.
Answer `{ ok: true, cafe, action }`.

### `account` — 🔑 My account
Body `{ user }`. Answer `{ ok: true, linked: false }` or
`{ ok: true, linked: true, name, plan: 'free'|'pro', google?, telegram?, phone: boolean }`.
The bot shows these in a card; it never receives the phone number back.

### `phone` — share or remove a phone number
Body `{ user, action: 'set', phone }` (E.164, `+` and 7–15 digits; only the person's own contact
card is accepted: `contact.user_id === from.id`) or `{ user, action: 'clear' }`.
Answer `{ ok: true }` or `{ ok: false, error: 'not_linked' }`. The bot does not store the number.

### `sessions`, `revoke`, `revoke_all` — 📱 Devices
- `sessions` body `{ user }` → `{ ok: true, linked: false }` or
  `{ ok: true, linked: true, sessions: [{ id, label, current? }] }`.
  `id` matches `[A-Za-z0-9_-]{4,40}` (it goes into callback data).
- `revoke` body `{ user, session }` → `{ ok: true }`, or 404 `{ error: 'not_found' }` when it was
  already gone (the bot says "already signed out").
- `revoke_all` body `{ user }` → `{ ok: true, n }`. The bot asks for a confirmation tap first.

CHTH ID must check that the session belongs to the account linked to `user.id`.

### `prefs`, `pref.set`, `mute_all` — 🔔 Notifications
- `prefs` body `{ user }` → `{ ok: true, linked: false }` or
  `{ ok: true, linked: true, items: [{ scope, on: 0|1, name? }] }`. `items` is what can be
  turned on for this account (nothing is listed for products the account doesn't use).
  Scopes match `[a-z][a-z0-9_]{1,40}`:
  `shop_buyer`, `shop_seller`, `gym`, `security`, `cafetx_<ref>`, `cafepromo_<ref>`, `ord_<ref>`.
  `name` is the café's display name for the three café scopes.
- `pref.set` body `{ user, scope, on }` → `{ ok: true, scope, on, name? }`, or
  `{ ok: false, error: 'not_linked' }`. **Turning on** requires a Telegram-linked account;
  turning off always works.
- `mute_all` body `{ user }` → `{ ok: true, n }`.

### `reach` — the person blocked or unblocked the bot
Sent from `my_chat_member` in private chats. Body `{ user: { id }, blocked: boolean }`.
CHTH ID should stop sending to a blocked person and mark Telegram unreachable on the account.
Answer `{ ok: true }`.

### `ping` — hub admin health
Body `{}` → `{ ok: true }`. Used by the `idping` hub action and the `idReachable` health flag.

## Notifications

By default **CHTH ID sends notifications itself** with the Telegram Bot API and the bot's token
(`CHTHTHCBOT_TOKEN` on the CHTH ID Worker; the token never reaches this repo). The bot is only
needed for the buttons under the message. To make a message the bot understands, send with
`parse_mode: 'HTML'` and end the inline keyboard with a Mute row:

```json
[{ "text": "🔕 Mute <label>", "callback_data": "mute:<scope>" }]
```

`mute:<scope>` and `unmute:<scope>` call `pref.set` (`on: false` / `on: true`); `notif` opens
`/notifications`; `rv:<session>` signs a device out (`revoke`); `ok` only answers the tap.
`callback_data` must stay within Telegram's 64 bytes (scopes are at most 41 characters).

### Optional: let the bot send (outbox)
If CHTH ID would rather queue jobs and let the bot render and send them, it can expose:

- `outbox.claim` body `{ limit }` → `{ ok: true, jobs: [Job] }`
- `outbox.ack` body `{ results: [{ id, ok, error? }] }` → `{ ok: true }`

`endpoints/tick.js` runs a pass (the `chththcbot tick` workflow, by hand). Neither call is
needed for the default path; if CHTH ID doesn't have them the pass does nothing.

A `Job` is:

```json
{
  "id": "…",
  "to": 123456789,
  "lang": "fa",
  "type": "cafe.order_status",
  "scope": "cafetx_laleh",
  "data": { "cafe": "Laleh", "order": "17", "status": "ready", "url": "https://chth.cafe/o/17" }
}
```

`to` is the Telegram user id, `lang` the Telegram language code if known. A job is refused as
`invalid` when its `type` is unknown, its scope isn't allowed for the type, or `to` isn't a
positive integer. Messages never mention anything beyond `data`; text is escaped and clipped.

| `type` | scopes | `data` |
|---|---|---|
| `shop.order_paid` | `shop_buyer` | `order`, `total?`, `url?` |
| `shop.order_status` | `shop_buyer` | `order`, `status`, `url?` |
| `shop.seller_sale` | `shop_seller` | `item`, `qty?`, `amount?`, `url?` |
| `shop.payout_sent` | `shop_seller` | `amount`, `dest?`, `url?` |
| `gym.workout_reminder` | `gym` | `routine?`, `url?` |
| `cafe.order_status` | `cafetx_<ref>`, `ord_<ref>` | `cafe`, `order`, `status`, `url?` |
| `cafe.booking_status` | `cafetx_<ref>` | `cafe`, `event`, `status`, `url?` |
| `cafe.promotion` | `cafepromo_<ref>` | `cafe`, `title`, `discount?`, `url?` |
| `auth.new_device` | `security` | `device`, `country?`, `session?` (adds 🚪 Sign out) |
| `test` | any first-party scope | none |

`status` is one of `processing shipped delivered cancelled confirmed declined preparing ready
completed` (translated) or free text (escaped). `url` must be `https://`; anything else is
dropped.

The result of a send is `ok`, `blocked` (the person blocked the bot; the bot also remembers it and
CHTH ID should record it with `reach`), `invalid` or `failed`.

## Consent rules the bot relies on

1. Every scope starts off. Signing in, linking and merging never turn one on.
2. A scope can be turned on only for a Telegram-linked account, by the person's own tap in the
   bot or on `id.chth.wtf`. The only implicit consent is `ord_<ref>` from opening a guest order
   link, for that order alone.
3. Every notification carries `mute:<scope>`; muting is immediate and undoable.
4. `/notifications` always shows what is on and mutes everything in one tap.
