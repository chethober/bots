# chththcbot

`@chththcbot` is the Telegram side of CHTH ID (`id.chth.wtf`): approve a sign-in with one tap,
link Google and Telegram, sign devices out, and choose which notifications you get from CHTH Café,
Gym and Shop. It runs serverless on tgcloud (Telegram
Serverless), like the other bots in this repo.

The bot keeps no accounts. CHTH ID owns accounts, sessions and notification choices; the bot shows
each step and reports the tap through signed calls (see [`docs/id-interface.md`](docs/id-interface.md)).

## What it does

- **Sign-in approval** (`?start=login_<token>`): the site, a match code, the device, a verified
  badge for cafés; Approve or Deny.
- **Link and merge** (`link_…`, `merge_…`): confirm that this Telegram belongs to a Google-signed-in
  CHTH account, or combine two accounts.
- **Café updates** (`optin_…`): order status and offers, two checkboxes that start off, saved on tap.
- **Guest orders** (`ord_…`): opening an order link tracks that order only; offers are a second tap.
- **Menu**: 🔑 My account (a card with the plan, linked sign-ins, optional phone), 🔔 Notifications,
  📱 Devices, ℹ️ About, language. Commands: `/account`, `/notifications`, `/devices`, `/about`, `/language`.
- **Notifications you can answer**: every message ends with 🔕 Mute; Undo and ⚙️ appear after.
- English, فارسی, العربية, Русский, Español.

## Consent rule

Notifications are opt-in and only after Telegram is linked. Signing in never turns anything on.
Every scope starts off, only a tap in the bot or on `id.chth.wtf` turns one on, and every
notification has a one-tap mute. The one implicit consent is opening a guest order link, for that
order's status only.

## Hub

Hub admin works like the sibling bots: `@chesoberbot` sends signed commands, `tgcloud/lib/hub_admin.js`
answers (users, blocked, approvals, links, merges, opt-ins, mutes, deliveries, `idConfigured` and
`idReachable`; actions `idping` and `notifytest`, which only messages the admin who asks).
Admin ids default to `6330862227` and `8028710032`.

## Setup (BotFather and secrets)

Nothing is deployed until `CHTHTHCBOT_TGCLOUD_TOKEN` exists: the deploy job prints a notice and
stops, so merging is safe.

1. In BotFather: `/newbot`, name **CHTH**, username `chththcbot`. If that handle is taken, change
   `BOT_USERNAME` in `tgcloud/lib/config.js` (and the matching setting in CHTH ID and the kit).
2. `/setdomain` for the bot: `https://id.chth.wtf` (Telegram Login Widget on the CHTH ID site).
3. Telegram Serverless → the bot → CLI Access: copy the project token into the repository secret
   `CHTHTHCBOT_TGCLOUD_TOKEN`.
4. Merge to `main` (the workflow deploys), then once: `npm run setup`, or run the `bot profiles`
   workflow for `chththcbot`. That sets the profile texts and the command menu.
5. Add the CHTH ID secrets below, and register `chththcbot` (the signing secret) on CHTH ID. Put
   the bot token on the CHTH ID Worker as `CHTHTHCBOT_TOKEN`; it is never needed in this repo.

Repository secrets (Settings → Secrets and variables → Actions). No secret value is in git.

| Secret | Required | Purpose |
|---|---|---|
| `CHTHTHCBOT_TGCLOUD_TOKEN` | to deploy | tgcloud project token |
| `CHTHTHCBOT_ID_SECRET` | for sign-in and notification settings | HMAC secret shared with CHTH ID (source `chththcbot`) |
| `CHTH_ID_URL` | no | defaults to `https://id.chth.wtf` |
| `CHTH_HUB_URL`, `CHTHTHCBOT_HUB_SECRET` | no | hub reporting |
| `CHTH_ADMIN_IDS` | no | JSON array of admin Telegram ids; defaults to the merged list |

Without `CHTHTHCBOT_ID_SECRET` the bot still answers, but every account feature says CHTH ID isn't
reachable and nothing is sent to CHTH ID.

## Development

```
npm ci
cp hub_secrets.example.js tgcloud/lib/hub_secrets.js      # reporting off; git-ignored
cp id_secrets.example.js  tgcloud/lib/id_secrets.js       # only to run against a real CHTH ID
npm test
```

Tests run against an in-memory SDK and a scripted CHTH ID, so they need neither network nor secrets
(`test/id-secrets-test.mjs` stands in for `id_secrets.js`). See [`AGENTS.md`](AGENTS.md) for the
module layout and platform rules.

MIT licensed.
