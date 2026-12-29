<h1 align="center">CVE alerts</h1>

<p align="center">
  A Telegram bot that posts new and trending vulnerabilities to private chats, groups and channels, with CVE search.<br>
  Runs serverless on <a href="https://core.telegram.org/bots/serverless">Telegram Serverless (tgcloud)</a>, Telegram's platform for bots. No server to host.
</p>

<p align="center">
  <a href="https://t.me/chsbrbot">Try it: @chsbrbot</a> · <a href="../LICENSE">MIT License</a>
</p>

---

The bot watches NVD, the CISA KEV catalog and GitHub, and sends an alert for every serious or actively exploited
CVE. Alerts are in each chat's language; channels get English.

The interface follows the [shared style](../README.md#how-they-work): buttons only, five languages, clean chat.

## Features

- **New CVEs:** every CVE that NVD publishes with a CVSS base score above **7.6** (`MIN_CVSS`).
- **Trending CVEs:** CVEs added to the [CISA KEV](https://www.cisa.gov/known-exploited-vulnerabilities-catalog)
  catalog in the last 30 days, and CVEs named by recently updated GitHub proof-of-concept repositories. The alert
  says why each one is trending (KEV, the FIRST EPSS score, the PoC repositories) and gives CISA's required action.
- **Who gets alerts:** everyone who pressed Start (they can switch alerts off in ⚙️ Settings), and every group or
  channel that adds the bot. In a channel the bot has to be an admin who can post messages.
- **Filters:** ⚙️ Settings sets which alerts arrive, and how:
  - 🎚 **Alert level**: high and critical (the default), critical only (new CVEs from CVSS 9.0,
    `CRITICAL_CVSS`), or exploited only (trending CVEs).
  - 👁 **Watchlist**: up to 20 products, vendors or words, such as `nginx`, `Fortinet` or `linux kernel`. When it
    isn't empty, an alert arrives only if a word names one of the CVE's affected products or appears in its
    description (as a whole word). Search results offer to add the search to it.
  - 📰 **Delivery**: each alert as it happens, or a daily or weekly digest of the alerts that pass the filters.
- **Groups and channels** have the same settings, changed by their admins from the private chat: ⚙️ Settings →
  📢 My groups and channels. A chat is listed for whoever added the bot; another admin can send
  `/settings@chsbrbot` in the group, or forward a post from the channel to ➕ Add. Admin rights are checked with
  Telegram on every change.
- **Follow a CVE:** 🔔 Follow on a CVE card sends an update when the CVE gets (or changes) its CVSS score, lands in
  CISA KEV, or gets a public exploit (up to 50 per user). Followed CVEs are looked up on NVD again every 12 hours
  with the requests a run has left.
- **Write-ups:** every 4 hours the vault pipeline ingests curated technical write-ups and GHSA/HackerOne items the NVD/KEV
  ticker does not already cover. They are never pushed as instant alerts; chats on a daily or weekly digest see them
  under the CVE list.
- **Search:** in the private chat, type a product, vendor, bug type or CVE id. The 🆕 Latest, 🔥 Trending and
  ⚡ Categories buttons open lists, and a CVE opens as a card with its bug types, affected products, CVSS vector,
  KEV status and exploit links.
- **Widgets in the private chat:** a CVE card (search results, lists, alerts, follow updates) shows as a message
  widget: the CVSS score in a ring coloured by its severity band, the whole description (a very long one opens with
  Show more), the eight CVSS metrics as bars, EPSS, the KEV due
  date counting down, a timeline and the affected products, with the card's buttons under it. 🔥 Trending and
  🆕 Latest show as a table. Groups and channels, and any widget that can't be sent, get the text card.

**The first run sends nothing.** It records the CVEs and trending entries already out there as `seeded`, so
switching on a new deployment doesn't flood every chat. Alerts start with the next CVE published after that.

## Admins

Admin lives in the private CHTH hub bot (`lib/hub_admin.js` answers its signed commands): the dashboard, stats, alert history, groups and channels, a test alert, a scheduler run and broadcasts.

Admins are also told when the bot is added to or removed from a group or channel.

## Run your own

You need Node.js 22+ and a bot from [@BotFather](https://t.me/BotFather).

```sh
git clone https://github.com/chethober/bots && cd bots/chsbrbot
npm install
cp secrets.example.js tgcloud/lib/secrets.js   # keys optional, the file is required
export NODE_USE_ENV_PROXY=1                    # only needed behind an HTTP proxy
npx tgcloud login                              # link the project to your bot (or set TGCLOUD_TOKEN)
npx tgcloud push                               # deploy code
npx tgcloud migrate                            # create the tables
npx tgcloud run endpoints/setup '{}'           # descriptions and command menus
npx tgcloud run endpoints/tick '{}'            # first run: records what's already out there
```

Thresholds and admin ids are in `tgcloud/lib/config.js`. The optional NVD API key and GitHub token go in the
git-ignored `tgcloud/lib/secrets.js`.

Then add the repository secret `CHSBRBOT_TGCLOUD_TOKEN` (the project's tgcloud token). The workflow runs
from the default branch only. `tgcloud run` uses the checked-out modules, so the workflow writes
`secrets.js` itself, from the optional secrets `CHSBRBOT_NVD_API_KEY` and `CHSBRBOT_GITHUB_TOKEN`.

### Switching over from the Cloudflare Worker

The bot used to be a Cloudflare Worker (`cve-telegram-notifier`, with the D1 database `cve-db`); its code is
in this repo's history before the tgcloud port.

1. Stop the Worker so it can't send alerts alongside this bot: delete it, or disable its cron trigger, in
   the Cloudflare dashboard (Workers → `cve-telegram-notifier` → Settings → Triggers).
2. Copy its subscribers: `npx wrangler login` with the account that owns `cve-db`, then
   `node scripts/import-from-d1.mjs` here.

## Tests

```sh
npm test      # renders real NVD records in every language and checks Telegram's limits; tests the alert filters, follow updates and write-up ingest
```

## How it works

Telegram Serverless has no cron, so [`.github/workflows/chsbrbot-tick.yml`](../.github/workflows/chsbrbot-tick.yml)
runs `endpoints/tick`. GitHub often starts that workflow only a few times a day, and the platform stops each
isolate after about 3 s, so the job loops bounded passes while work remains ([`scripts/tick-loop.mjs`](scripts/tick-loop.mjs),
[`lib/scheduler.js`](tgcloud/lib/scheduler.js)):

1. reload the CISA KEV catalog (twice a day), in chunks if the catalog does not fit in one pass;
2. fetch the CVEs NVD published since the last run and queue an alert for each one above the threshold;
3. queue an alert for each new trending CVE;
4. fetch NVD details and EPSS scores for queued trending alerts;
5. look followed CVEs up on NVD again, with the requests left;
6. deliver queued alerts chat by chat, skipping chats whose filters leave the alert out or that get digests. Each alert remembers the last chat it reached, so delivery picks up where the last pass stopped;
7. send updates on followed CVEs;
8. send the daily and weekly digests that are due, including write-ups ingested since the last digest.

Without an NVD API key a pass makes at most 1 NVD request; with a key in `tgcloud/lib/secrets.js` it makes up to 2.
That request rotates among poll, enrich and follows so none of them starve. After poll and trending finish, later
passes in the same workflow run skip those fetches and spend the time on delivery. The loop waits between NVD
requests to stay inside 5 requests / 30 s without a key. A partial NVD window is resumed on the next pass. The
runtime has no `setTimeout`, so the scheduler does not pause between sends; a Telegram 429 stops the pass and the
next one continues from the saved cursor. A workflow run sends at most 160 alerts so a 24 h lookback cannot flood
every chat at once.

Private-chat CVE widgets are sent when Telegram accepts them. Production currently answers `sendWidget` with
`INPUT_MEDIA_WIDGET_NOT_ALLOWED` for general bots, so the same alert goes out as the text card and the rest of
the queue continues.

```
tgcloud/
├── schema.js              tables: chats, cves, kev, alerts (the queue), follows, managers, settings, writeups
├── handlers/              private chat (message), its buttons (callback_query), joining and leaving chats (my_chat_member)
├── endpoints/             tick (the scheduler), setup (bot profile), importChats (switch-over), ingest (daily write-ups)
└── lib/
    ├── scheduler.js       the eight steps above
    ├── runtime.js         sleep and tick limits for the tgcloud isolate
    ├── nvd.js · feeds.js  NVD, CISA KEV, EPSS and GitHub
    ├── cves.js            the CVE store: lookups, search, lists
    ├── filters.js         each chat's alert level, watchlist and delivery
    ├── digest.js · follows.js · writeups.js   daily and weekly digests, followed CVEs, ingested write-ups
    ├── managers.js        who may change a group's or channel's settings
    ├── input.js           questions answered by the next message
    ├── views.js · format.js · strings.js   screens, cards and alerts, translated texts
    ├── screen.js          the private chat's clean screens (text or widget)
    ├── cvewidget.js · signals.js   widget payloads for CVE cards and lists, and their KEV/EPSS/PoC data
    ├── widgets/           message widgets: sending (index.js) and the templates (cve, cvelist)
    └── config.js          thresholds and admin ids
test/                      npm test
scripts/check-widgets.js   widget templates within sendWidget's size limits (part of npm test)
scripts/import-from-d1.mjs one-off: copies the subscribers of the old Cloudflare Worker
```

See [`AGENTS.md`](AGENTS.md) for the platform's module rules and [`docs/tgcloud-sdk.md`](docs/tgcloud-sdk.md) for the SDK reference.

## Contributing

Issues and pull requests are welcome. Run `npm test` before sending a change.

## License

[MIT](../LICENSE)
