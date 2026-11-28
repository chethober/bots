<h1 align="center">Group companion</h1>

<p align="center">
  A Telegram bot for groups of friends: shared expenses, polls, event RSVPs, reminders and birthdays, shared lists and notes,
  a welcome with the rules, and quiet moderation for admins.<br>
  Runs serverless on <a href="https://core.telegram.org/bots/serverless">Telegram Serverless (tgcloud)</a>, Telegram's platform for bots. No server to host.
</p>

<p align="center">
  @chthgpbot · v1.0.0 · <a href="../LICENSE">MIT License</a>
</p>

---

Add the bot to a group or supergroup and send `/help`. Everything is per group: its language, time zone, currency, rules and
filters. Nothing runs until an admin turns it on, except the commands anyone can use.

## Features

### For everyone

- **💸 Expenses.** `/join` the pool, then `/add 60 Dinner`. A card asks how to split it: equally between everyone, between chosen people, or by
  custom shares. Custom shares can be typed straight into the command: `/add 90 Taxi @ann=30 @bob=60`, percentages
  (`@ann=40% @bob=60%`) or weights (`@ann=2x @bob=1x`); `paid=@bob` records that someone else paid. `/balance` shows who owes whom and the fewest
  payments that settle it (also as an in-message HTML widget in the private chat), `/settle @ann 20` records a payment, `/history` lists recent
  expenses and `/undo` / `/restore` take one back. Amounts are whole minor units, so shares always add up to the cent; the leftover cent rotates
  between people. Digits in Persian and Arabic and `1.200,50` style numbers are understood. `/currency EUR` sets the label and the number of decimals (locked once there are expenses).
- **📊 Polls.** `/poll Where to eat? | Pizza | Sushi | Burgers` posts a Telegram poll (`/poll Movie tonight?` is a yes / no / maybe poll);
  `/closepoll` (as a reply to it) stops it and posts the result; only whoever started the poll, or an admin, can.
- **📅 Events with RSVP.** `/event Pizza night | Friday 8pm` posts a card with ✅ In / ❌ Out / 🤔 Maybe buttons that update in place. `/events`
  lists the open ones, `/endevent` or the 🔒 button closes one.
- **⏰ Reminders and 🎂 birthdays.** `/remind 2h call mom`, `/remind 18:30 pizza`, `/remind 2026-12-31 22:00 party`; `/reminders` lists and cancels.
  `/birthday Ann 03-21` wishes happy birthday every year; `/birthdays` lists them. Times use the group's time zone (`/timezone +3:30`, admins).
- **📝 Lists and notes.** `/list groceries milk, eggs` makes or extends a list with tick buttons, `/lists`, `/rmitem groceries 2`, `/dellist`.
  `/note wifi The password is abc123` saves a note, `/note wifi` reads it, `/notes` lists them, `/delnote wifi` removes one.
- **📜 Welcome and rules.** `/rules` shows the rules; newcomers get the welcome message with a Rules button that opens the rules in a private chat.
- **🚩 Reports.** `/report` as a reply flags a message to the admins.
- **ℹ️ About, 🌐 language, ⭐ tips**, like the other bots here, in English, Persian, Arabic, Russian and Spanish. The private chat has the usual reply
  keyboard: 💰 My balances (every group you are in, with its balances), 📖 How it works, ℹ️ About, 🌐 Language.

### For admins (quiet moderation)

The bot must be an admin of the group with the rights to delete messages, restrict members, and pin; topic helpers also need "Manage topics".
Admins are never filtered, warned, muted or flood-limited by the bot, and every command here refuses non-admins. `/settings` shows all of it as one
panel with toggles.

- **⚠️ Warn → mute ladder.** `/warn reason` (reply or @username/mention). At the warning limit (`/warnlimit`, default 3) the person is muted for
  `/mutetime` (default 24h) and their warnings are cleared. A repeat offender (reaching the limit again within 90 days) is muted 7 times as long,
  then for 30 days. `/unwarn`, `/resetwarns`, and `/warns` (with the history: warnings, mutes, who did it and when; anyone can look at their own). The warning card has an
  ↩️ Remove warning button. `/mute 2h reason`, `/unmute`, `/kick` (removed but able to rejoin).
- **🔒 Lock.** `/lock` or `/lock 1h` makes the chat admins-only; `/unlock` puts the chat's own permissions back. A timed lock ends by itself.
- **🌙 Night quiet hours.** `/quiet 23:00 07:00` locks the chat every night in the group's time zone and opens it in the morning;
  `/quiet off`. An admin who unlocks in the middle of the night keeps it open until the morning.
- **🚪 New-member gate.** `/gate button` (tap to prove you are a person) or `/gate captcha` (answer a small sum); `/gate off`. Newcomers can't write until
  they pass, and are removed after 5 minutes if they never do (they can rejoin).
- **🔗 Link, forward and media policy.** `/antilink delete|warn|off`, `/antiforward on|off`, `/media sticker off` (also `photo`, `video`, `animation`,
  `voice`, `document`, or `all`); non-admins' messages that break the policy are deleted.
- **⏱ Anti-flood.** `/antiflood 5` mutes someone for 5 minutes for more than 5 messages in 10 seconds (3 to 30); `/antiflood off`.
- **🚩 Report queue.** Members' `/report`s arrive as cards (with a link to the message) with 🗑 Delete, ⚠️ Warn, 🔇 Mute and ✅ Dismiss buttons;
  `/reports` lists the open ones.
- **📋 Admin log.** `/setlog` sends a line for every moderation action to the admin's private chat with the bot; `/setlog topic` sends it to the
  topic where it is typed (use a private admin topic); `/setlog off`. (An admin must have started the bot once.)
- **🧹 Mass cleanup.** `/purge` as a reply deletes everything from that message to the command; `/purge 10 @ann` deletes someone's last 10 messages
  (turn `/cleanup on` first, so the bot remembers message ids for 48 hours). Both ask for confirmation. Telegram only lets bots delete messages
  younger than 48 hours.
- **🧵 Topics.** In a forum: `/newtopic Plans`, `/closetopic`, `/reopentopic`, `/renametopic New name`.
- **Setup:** `/setwelcome Hi {name}, welcome to {title}!`, `/welcome on|off`, `/setrules …`, `/timezone`, `/currency`, `/language`.

### Commands

| Who | Commands |
|---|---|
| everyone | `/start` `/help` (`/help expenses`) `/about` `/rules` `/join` `/leave` `/members` `/currency` `/add` `/balance` `/settle` `/history` `/undo` `/restore` `/poll` `/closepoll` `/event` `/events` `/endevent` `/remind` `/reminders` `/birthday` `/birthdays` `/list` `/lists` `/rmitem` `/dellist` `/note` `/notes` `/delnote` `/report` |
| admins | `/settings` `/language` `/timezone` `/warn` `/unwarn` `/warns` `/resetwarns` `/mute` `/unmute` `/kick` `/warnlimit` `/mutetime` `/lock` `/unlock` `/quiet` `/gate` `/antilink` `/antiforward` `/media` `/antiflood` `/reports` `/purge` `/cleanup` `/setlog` `/welcome` `/setwelcome` `/setrules` `/newtopic` `/closetopic` `/reopentopic` `/renametopic` |

`endpoints/setup.js` publishes a short member menu and a longer admin menu (scope `all_chat_administrators`) in all five languages.

### Limits and things to know

- **No cron on tgcloud.** Reminders, birthdays, the end of a timed lock, join-gate deadlines and quiet hours are checked at the start of every update
  the bot receives and by the scheduled workflow `.github/workflows/chthgpbot-tick.yml` (every 5 minutes; GitHub may delay a scheduled run, so a
  quiet group can see a reminder a few minutes late). Quiet hours are enforced on every group message as well, so they flip on the first message
  after the boundary even when the tick is late.
- **The bot sees every group message** (it is an admin), but it reads text only to run commands, to find links when the link filter is on, and to
  count messages per person when anti-flood is on. It does not log messages. `/purge N @user` needs `/cleanup on` (message ids only, 48 hours).
- **@username targets** (`/warn @ann`, `/purge 5 @ann`) work for people the bot knows (they used `/join`); otherwise reply to their message or
  mention them from the autocomplete list. Telegram bots cannot look up usernames.
- **Anonymous admins** (posting as the group) cannot use `/setlog`, because the log needs a person to send to.
- **Unmuting** gives the person the chat's ordinary member permissions (never admin powers); while the chat is locked it uses the permissions saved
  when it was locked.
- **Telegram Bot API limits:** a bot cannot restrict admins, delete messages older than 48 hours, or read history; widgets only render in private chats.
- Not built, on purpose: random pick, karma, media dump.

## Run your own

You need Node.js 18+ and a bot from [@BotFather](https://t.me/BotFather).

```sh
git clone https://github.com/chethober/bots && cd bots/chthgpbot
npm install
cp hub_secrets.example.js tgcloud/lib/hub_secrets.js   # hub reporting and admins, off by default
npx tgcloud login                                      # link the project to your bot (the project token)
npx tgcloud push                                       # deploy the code
npx tgcloud migrate                                    # create the tables
npx tgcloud run endpoints/setup '{}'                   # descriptions and command menus
```

`tgcloud login` is what sets the bot's token and webhook up; there is no `BOT_TOKEN` in this repository. For the timers, run
`npx tgcloud run endpoints/tick '{}'` every few minutes (the included workflow does it from GitHub Actions).

**BotFather setup**

1. `/newbot` → name "Group companion" (or similar), username `chthgpbot`.
2. *Bot Settings* → *Groups* → allow the bot to be added to groups. *Group Privacy* can stay on or off: the bot is made an admin, and an admin sees all
   messages either way.
3. *Bot Settings* → **Bot-to-Bot Communication Mode** → on. The CHTH hub's admin bot (@chesoberbot) reaches this bot with signed bot-to-bot messages
   (stats, metrics, version, health, ping, manifest); without the setting Telegram refuses them.
4. Commands and descriptions are set by `endpoints/setup.js` (step above); there is nothing to type into `/setcommands`.
5. Add the bot to a group and make it an admin with: delete messages, ban/restrict users, pin messages (and manage topics for forums).

**Secrets (all optional except the token).** The bot has no API keys of its own.

| Where | Name | What for |
|---|---|---|
| repository secret | `CHTHGPBOT_TGCLOUD_TOKEN` | the bot's tgcloud project token: CI deploys `main` and runs the 5-minute tick only when it is set |
| repository secret | `CHTH_HUB_URL`, `CHTHGPBOT_HUB_SECRET` | hub reporting and hub admin commands (the same secret goes into the hub's `SOURCE_SECRETS` under `chthgpbot`) |
| repository secret | `CHTH_ADMIN_IDS` | JSON array of the shared admin ids; defaults to `[6330862227, 8028710032]` |
| local file | `tgcloud/lib/hub_secrets.js` | the same three, for a manual deploy (git-ignored; copy `hub_secrets.example.js`) |

### Release

`package.json` and the hub admin `version` say `1.0.0`. On `main`, once `CHTHGPBOT_TGCLOUD_TOKEN` is set, CI deploys and
`.github/scripts/release.mjs` cuts the GitHub release `chthgpbot-v1.0.0` (the first release takes the package's version; later deploys raise the
patch number, and raising `version` in `package.json` starts a new minor or major). Without the token the deploy job only prints a notice, so merging
does not deploy and no tag appears yet. The hub's bot posts each new release to the updates channel.

## How it works

```
tgcloud/
├── schema.js                 settings, pools, members, expenses, drafts, events, rsvps, reminders, warns, modlog, reports, msg_log, flood, lists, list_items, notes, hub_commands
├── handlers/
│   ├── message.js            hub admin commands first, then due timers, then private chat or group
│   ├── edited_message.js     the link / forward / media filters also see edits
│   ├── callback_query.js     every inline button
│   ├── my_chat_member.js     added to / removed from a chat
│   └── pre_checkout_query.js ⭐ tips
├── endpoints/
│   ├── tick.js               the clock: due reminders, gate deadlines, timed locks, quiet hours
│   └── setup.js              one-off: descriptions and command menus
└── lib/
    ├── group.js · callbacks.js · private.js     routing: group commands, buttons, the private chat
    ├── expense.js · split.js · money.js · parse.js · ledger.js     the expense module (pure maths in split.js / money.js)
    ├── polls.js · events.js · reminders.js · lists.js · when.js · crewparse.js     polls, RSVP, reminders and birthdays, lists and notes
    ├── mod.js · modcmds.js · guard.js · lock.js · gate.js · reports.js · purge.js · topics.js · welcome.js · panel.js     quiet moderation
    ├── tick.js               everything that is due, called by every update and by the endpoint
    └── strings*.js · i18n.js · views.js · screen.js · hub_admin.js · tips.js · report.js · …
```

### Data model

Amounts are integer minor units; timestamps are unix seconds. No foreign keys (tgcloud forbids them): children are deleted by code.

| Table | Holds |
|---|---|
| `pools` | one row per chat: language, time zone, currency, welcome and rules, every moderation switch, the lock state, the admin log destination |
| `members`, `expenses`, `drafts` | the expense pool: people who joined, expenses and settlements (soft-deleted for undo), unfinished expense cards |
| `events`, `rsvps` | RSVP cards and the in / out / maybe answers |
| `reminders` | reminders, yearly birthdays, timed-lock endings (`unlock`) and newcomer deadlines (`gate`); due rows are fired by `tick` |
| `warns`, `modlog` | active warnings, and the history of what moderation did (who, when, why) |
| `reports` | member reports and what the admin did about them |
| `msg_log`, `flood` | message ids for `/purge` (48 hours, only with cleanup on) and anti-flood counters |
| `lists`, `list_items`, `notes` | shared lists and notes |
| `settings`, `hub_commands` | small key/value state (language choices, who started each poll, clean-chat screen ids), and hub commands already run (idempotence) |

Privacy: the bot stores what a group already shows or asked it to keep, never message text beyond that; see the note at the top of
[`tgcloud/schema.js`](tgcloud/schema.js) and ℹ️ About in the bot.

## Tests

`npm test` runs, on Node 22, with an in-memory stand-in for the tgcloud SDK: every module loads; strings exist in all five languages with the same
placeholders and balanced HTML; money, split and parsing rules; time parsing; hub admin; the profile; and `test/flow.mjs`, which drives the real
handlers through every module (expenses, polls, events, reminders, lists, the welcome, the join gate, the warn ladder, mutes, locks, quiet hours, the
filters, anti-flood, reports, the admin log, purge, topics, the settings panel and the private chat).

See [`AGENTS.md`](AGENTS.md) for the platform's module rules and [`docs/tgcloud-sdk.md`](docs/tgcloud-sdk.md) for the SDK reference.

## License

[MIT](../LICENSE)
