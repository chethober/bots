// One scheduler pass. Telegram Serverless has no cron: endpoints/tick.js runs
// this and a GitHub Actions workflow calls it every ~10 minutes.
//
// The platform kills a run after about 3 s of wall time, so each pass stays
// inside TICK_BUDGET_MS and leaves the rest for the next pass. GitHub often
// fires the workflow only a few times a day, so the workflow loops passes
// while `more` is set. Each pass fetches first, then delivers, so a CVE found
// in this workflow run can go out in the same run:
//   1. kev       reload the CISA KEV catalog, twice a day, in chunks
//   2. poll      fetch CVEs published since the last run from NVD; queue an
//                alert for each one above MIN_CVSS
//   3. trending  queue an alert for each new KEV entry or GitHub PoC
//   4. enrich    fetch NVD details and EPSS scores for queued trending alerts
//   5. follows   look followed CVEs up on NVD again with the requests left
//   6. deliver   send queued alerts chat by chat, until the time budget is used
//   7. updates   tell chats about changes to the CVEs they follow
//   8. digests   send the daily and weekly digests that are due
//
// The very first run records what is already out there as `seeded` instead of
// sending it, so switching the bot over doesn't flood every chat.

import { api, db, BotApiError } from 'sdk';
import { and, eq, gt, inArray, asc, sql } from 'sdk/db';
import { alerts, chats, cves, kev } from '../schema.js';
import { MIN_CVSS, KEV_DAYS, NVD_API_KEY } from './config.js';
import { getSetting, saveSetting } from './settings.js';
import { publishedBetween, lookup } from './nvd.js';
import { fetchKev, saveKev, epssScores, githubPocs } from './feeds.js';
import { saveCves, fromKev } from './cves.js';
import { alertMessage, esc } from './format.js';
import { isGone, migrate, setActive } from './chats.js';
import { LOCALES } from './i18n.js';
import { wantsAlert, modeOf } from './filters.js';
import { refreshFollowed, notifyFollowers } from './follows.js';
import { sendDigests } from './digest.js';
import { t } from './strings.js';
import { cveWidget, tagLine } from './cvewidget.js';
import { sendWidgetCard, isPrivateChat } from './widgets/index.js';
import { sleep, canWait, TICK_BUDGET_MS, TICK_MAX_SENDS, TICK_NVD_PAGE } from './runtime.js';

const KEV_EVERY_MS = 12 * 3600_000;
const FIRST_LOOKBACK_MS = 2 * 3600_000; // first run, or after the cursor is lost
const MAX_LOOKBACK_MS = 24 * 3600_000; // after downtime, don't alert older CVEs
const OVERLAP_MS = 15 * 60_000; // NVD can list a CVE a little after its publish time
const LOCK_STALE_MS = 15_000;
const MAX_TRIES = 3;
const ENRICH_PENDING = 3;
const ENRICH_BACKLOG = 2;
const PACE_MS = 40;
// Don't start a fetch that cannot finish before the platform's wall timer.
const FETCH_SLACK_MS = 700;

const nowSec = () => Math.floor(Date.now() / 1000);
const timeLeft = (deadline) => deadline - Date.now();

export async function runTick({
  budgetMs = TICK_BUDGET_MS, maxSends = TICK_MAX_SENDS, skipPoll = false, skipTrending = false,
} = {}) {
  const started = Date.now();
  const deadline = started + budgetMs;
  const report = { at: new Date(started).toISOString(), errors: [] };
  if (!(await lock(started))) return { ...report, skipped: 'another run holds the lock' };
  try {
    const seeding = !(await getSetting('seeded'));
    if (seeding) report.seeding = true;
    // NVD allows 5 requests per 30 s without a key, 50 with one. A 3 s tick
    // cannot spend the old budget of 3 / 20 requests. Without a key the single
    // request rotates among poll, enrich and follows so none of them starve.
    const nvd = { left: NVD_API_KEY ? 2 : 1, used: 0 };
    const owner = await chooseNvdOwner({ skipPoll });
    const inbound = [
      ['kev', () => refreshKev(started, deadline)],
      ['poll', () => pollNew(started, nvd, seeding, deadline, { skip: skipPoll, reserve: owner && owner !== 'poll' })],
      ['trending', () => (skipTrending ? { skipped: true } : pollTrending(seeding, deadline))],
      ['enrich', () => enrich(nvd, deadline)],
      ['follows', () => refreshFollowed(nvd, deadline)],
    ];
    let complete = true;
    for (const [name, step] of inbound) {
      if (Date.now() > deadline) {
        complete = false;
        break;
      }
      try {
        report[name] = await step();
      } catch (e) {
        complete = false;
        console.error(`tick ${name}:`, e);
        report.errors.push(`${name}: ${e.message}`);
      }
    }
    const outbound = [
      ['deliver', () => deliver(deadline, maxSends)],
      ['updates', () => notifyFollowers(deadline, chatLocale)],
      ['digests', () => sendDigests(deadline)],
    ];
    for (const [name, step] of outbound) {
      if (Date.now() > deadline) break;
      try {
        report[name] = await step();
      } catch (e) {
        console.error(`tick ${name}:`, e);
        report.errors.push(`${name}: ${e.message}`);
      }
    }
    // Seeding ends only after a run that recorded everything without errors.
    if (seeding && complete && !report.poll?.partial) await saveSetting('seeded', String(started));
    report.nvd = nvd.used;
    report.more = workRemains(report);
  } finally {
    await saveSetting('lock', '0');
  }
  report.ms = Date.now() - started;
  await saveSetting('last_tick', JSON.stringify(report)).catch(() => {});
  return report;
}

export function workRemains(report) {
  if (!report.deliver || !report.updates || !report.digests) return true;
  if (report.deliver?.more || report.poll?.partial || report.poll?.deferred || report.trending?.deferred) return true;
  if (report.updates?.more || report.digests?.more) return true;
  if (report.kev === 'deferred' || (typeof report.kev === 'string' && report.kev.includes('/'))) return true;
  if (report.enrich?.pending && !report.enrich?.ready && report.nvd === 0) return true;
  if (report.enrich?.pending > (report.enrich?.ready ?? 0)) return true;
  return false;
}

async function followsNeedNvd() {
  const stale = await db.all(sql`SELECT DISTINCT f.cve_id AS id FROM follows f
    LEFT JOIN cves c ON c.id = f.cve_id
    WHERE COALESCE(c.updated_at, 0) < ${nowSec() - 12 * 3600}
    LIMIT 1`);
  return stale.length > 0;
}

async function chooseNvdOwner({ skipPoll }) {
  const owners = [];
  if (!skipPoll) owners.push('poll');
  if (await enrichNeedsNvd()) owners.push('enrich');
  if (await followsNeedNvd()) owners.push('follows');
  if (!owners.length) return null;
  const last = (await getSetting('nvd_owner')) || '';
  const next = owners.includes(last) ? owners[(owners.indexOf(last) + 1) % owners.length] : owners[0];
  await saveSetting('nvd_owner', next);
  return next;
}

async function enrichNeedsNvd() {
  const pending = await db.select().from(alerts)
    .where(and(eq(alerts.kind, 'trending'), eq(alerts.status, 'pending')))
    .orderBy(asc(alerts.id)).limit(ENRICH_PENDING).all();
  if (!pending.length) return false;
  const known = new Set((await db.select({ id: cves.id }).from(cves)
    .where(inArray(cves.id, pending.map((a) => a.cveId))).all()).map((r) => r.id));
  return pending.some((a) => !known.has(a.cveId));
}

async function chatLocale(id) {
  return (await db.select({ locale: chats.locale }).from(chats).where(eq(chats.id, id)).get())?.locale;
}

// A lease in the settings table, so an admin's "run now" can't overlap the cron.
async function lock(now) {
  await db.run(sql`INSERT OR IGNORE INTO settings (key, value) VALUES ('lock', '0')`);
  const res = await db.run(sql`UPDATE settings SET value = ${String(now)}
    WHERE key = 'lock' AND CAST(value AS INTEGER) < ${now - LOCK_STALE_MS}`);
  return res.rowsAffected === 1;
}

async function refreshKev(now, deadline) {
  const last = Number(await getSetting('kev_loaded')) || 0;
  const offset = Number(await getSetting('kev_offset')) || 0;
  if (!offset && now - last < KEV_EVERY_MS) return 'fresh';
  if (timeLeft(deadline) < FETCH_SLACK_MS + 400) return 'deferred';
  const rows = await fetchKev();
  const saved = await saveKev(rows, { offset, deadline: deadline - 200 });
  if (!saved.done) {
    await saveSetting('kev_offset', String(saved.next));
    return `${saved.next}/${saved.total} entries`;
  }
  await saveSetting('kev_offset', '0');
  await saveSetting('kev_loaded', String(now));
  return `${saved.total} entries`;
}

// Queue an alert per CVE; existing (cve, kind) pairs are left alone.
async function queue(rows) {
  if (!rows.length) return 0;
  const added = await db.insert(alerts).values(rows).onConflictDoNothing().returning({ id: alerts.id }).run();
  return added.length;
}

async function pollNew(now, nvd, seeding, deadline, { skip = false, reserve = false } = {}) {
  if (skip) return { skipped: true };
  // A partial window is resumed on the next tick: restarting from page 0 after
  // downtime would never finish once a tick can only spend one NVD request.
  let from = Number(await getSetting('nvd_win_from')) || 0;
  let to = Number(await getSetting('nvd_win_to')) || 0;
  let start = Number(await getSetting('nvd_start')) || 0;
  if (!from || !to) {
    const cursor = Number(await getSetting('nvd_cursor')) || 0;
    from = cursor ? Math.max(cursor - OVERLAP_MS, now - MAX_LOOKBACK_MS) : now - FIRST_LOOKBACK_MS;
    to = now;
    start = 0;
    await saveSetting('nvd_win_from', String(from));
    await saveSetting('nvd_win_to', String(to));
    await saveSetting('nvd_start', '0');
  }
  let fetched = 0;
  let queued = 0;
  for (; ; start += TICK_NVD_PAGE) {
    if (nvd.left <= 0 || (reserve && nvd.left <= 1) || timeLeft(deadline) < FETCH_SLACK_MS) {
      await saveSetting('nvd_start', String(start));
      return { fetched, queued, partial: true, deferred: !!reserve };
    }
    nvd.left--;
    nvd.used++;
    const page = await publishedBetween(from, to, start, TICK_NVD_PAGE);
    await saveCves(page.items);
    fetched += page.items.length;
    queued += await queue(page.items
      .filter((c) => c.score != null && c.score > MIN_CVSS)
      .map((c) => ({ cveId: c.id, kind: 'new', status: seeding ? 'seeded' : 'sending', createdAt: nowSec() })));
    if (start + page.items.length >= page.total || !page.items.length) break;
  }
  await saveSetting('nvd_cursor', String(to));
  await saveSetting('nvd_win_from', '0');
  await saveSetting('nvd_win_to', '0');
  await saveSetting('nvd_start', '0');
  return { fetched, queued };
}

// Trending: KEV entries added in the last KEV_DAYS days, and CVEs named by
// recently updated GitHub PoC repositories.
async function pollTrending(seeding, deadline) {
  if (timeLeft(deadline) < FETCH_SLACK_MS) return { candidates: 0, queued: 0, deferred: true };
  const since = new Date(Date.now() - KEV_DAYS * 86400_000).toISOString().slice(0, 10);
  const recentKev = await db.select().from(kev).where(sql`${kev.dateAdded} >= ${since}`).all();
  const pocs = await githubPocs().catch((e) => {
    console.warn('GitHub PoC search failed:', e.message);
    return {};
  });
  const kevById = new Map(recentKev.map((k) => [k.cveId, k]));
  const ids = [...new Set([...kevById.keys(), ...Object.keys(pocs)])];
  if (!ids.length) return { candidates: 0, queued: 0 };

  // KEV signals for GitHub-only candidates that are in the catalog from before.
  const ghOnly = ids.filter((id) => !kevById.has(id));
  if (ghOnly.length) {
    for (const k of await db.select().from(kev).where(inArray(kev.cveId, ghOnly)).all()) kevById.set(k.cveId, k);
  }

  const queued = await queue(ids.map((id) => ({
    cveId: id,
    kind: 'trending',
    status: seeding ? 'seeded' : 'pending',
    signals: { kev: kevSignal(kevById.get(id)), pocs: pocs[id] ?? [] },
    createdAt: nowSec(),
  })));
  return { candidates: ids.length, queued };
}

const kevSignal = (k) => (k ? {
  dateAdded: k.dateAdded, requiredAction: k.requiredAction, dueDate: k.dueDate,
} : null);

// Pending trending alerts need the CVE's details (NVD) and EPSS score before
// they go out. NVD requests left over also fill in details for seeded ones,
// so the 🔥 Trending list has descriptions.
async function enrich(nvd, deadline) {
  const pending = await db.select().from(alerts)
    .where(and(eq(alerts.kind, 'trending'), eq(alerts.status, 'pending')))
    .orderBy(asc(alerts.id)).limit(ENRICH_PENDING).all();
  const backlog = await db.all(sql`SELECT a.id, a.cve_id AS cveId, a.tries FROM alerts a
    LEFT JOIN cves c ON c.id = a.cve_id
    WHERE a.kind = 'trending' AND a.status = 'seeded' AND c.id IS NULL AND a.tries < ${MAX_TRIES}
    ORDER BY a.id DESC LIMIT ${ENRICH_BACKLOG}`);

  const all = [...pending, ...backlog];
  if (!all.length) return { pending: 0, ready: 0, backlog: 0 };

  // EPSS only adds a line to the alert; when it's down the alert goes without.
  const epss = pending.length && timeLeft(deadline) >= FETCH_SLACK_MS
    ? await epssScores(pending.map((a) => a.cveId)).catch((e) => {
      console.warn('EPSS failed:', e.message);
      return {};
    })
    : {};

  const known = new Set((await db.select({ id: cves.id }).from(cves)
    .where(inArray(cves.id, all.map((a) => a.cveId))).all()).map((r) => r.id));

  let ready = 0;
  for (const a of all) {
    if (Date.now() > deadline) break;
    let tries = a.tries;
    let found = known.has(a.cveId);
    if (!found && nvd.left > 0 && timeLeft(deadline) >= FETCH_SLACK_MS) {
      nvd.left--;
      nvd.used++;
      try {
        const cve = await lookup(a.cveId);
        if (cve) await saveCves([cve]);
        found = true; // NVD answered: with the CVE, or that it doesn't have it
      } catch (e) {
        console.warn('NVD lookup failed', a.cveId, e.message);
        tries++;
      }
    } else if (!found) continue;
    if (!pending.includes(a)) {
      await db.update(alerts).set({ tries: found ? MAX_TRIES : tries }).where(eq(alerts.id, a.id)).run();
      continue;
    }
    // Go ahead once details are in, or NVD failed MAX_TRIES times.
    const go = found || tries >= MAX_TRIES;
    const signals = { ...a.signals, epss: epss[a.cveId] ?? a.signals?.epss ?? null };
    await db.update(alerts).set({ tries, signals, ...(go ? { status: 'sending' } : {}) }).where(eq(alerts.id, a.id)).run();
    if (go) ready++;
  }
  return { pending: pending.length, ready, backlog: backlog.length };
}

// Send alerts oldest first. Each alert walks the active chats in id order;
// `cursor` remembers the last chat it reached, so a run that stops halfway is
// picked up by the next one. Chats whose filters (lib/filters.js) leave the
// alert out, or that get digests instead, are skipped. Admin broadcasts (kind 'broadcast', the text in
// `signals`) travel the same way.
async function deliver(deadline, maxSends) {
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let done = 0;
  for (;;) {
    const alert = await db.select().from(alerts).where(eq(alerts.status, 'sending')).orderBy(asc(alerts.id)).get();
    if (!alert) break;
    const broadcast = alert.kind === 'broadcast';
    const cve = broadcast ? null : await alertCve(alert.cveId);
    const rendered = {};
    let cursor = alert.cursor;
    let saved = cursor;
    for (;;) {
      if (Date.now() > deadline || sent >= maxSends) return { sent, failed, skipped, done, more: true };
      const where = [eq(chats.active, true)];
      if (cursor != null) where.push(gt(chats.id, cursor));
      if (broadcast && alert.signals?.channelsOnly) where.push(eq(chats.type, 'channel'));
      const batch = await db.select({
        id: chats.id, locale: chats.locale, level: chats.level, watch: chats.watch, mode: chats.mode,
      }).from(chats).where(and(...where)).orderBy(asc(chats.id)).limit(25).all();
      if (!batch.length) break;
      for (const chat of batch) {
        if (Date.now() > deadline || sent >= maxSends) return { sent, failed, skipped, done, more: true };
        if (!broadcast && (modeOf(chat) !== 'instant' || !wantsAlert(chat, alert.kind, cve))) {
          // Saved with the next send or at the end of the batch: a run that
          // stops before then only looks at these chats again.
          cursor = chat.id;
          skipped++;
          continue;
        }
        const locale = LOCALES.includes(chat.locale) ? chat.locale : 'en';
        rendered[locale] ??= broadcast
          ? { text: `📢 ${esc(alert.signals?.text)}` }
          : { ...alertMessage(cve, alert.kind, alert.signals, locale), widget: alertWidget(alert, cve, locale) };
        let outcome;
        try {
          outcome = await sendAlert(chat.id, rendered[locale]);
        } catch (e) {
          // Transient / unexpected: keep the cursor so this chat is retried.
          console.warn('alert not sent to', chat.id, e.description ?? e.message);
          return { sent, failed, skipped, done, more: true, retry: true };
        }
        if (outcome === 'retry') return { sent, failed, skipped, done, more: true, rateLimited: true };
        if (outcome === 'sent') sent++;
        else failed++;
        cursor = saved = chat.id;
        await db.update(alerts).set({ cursor }).where(eq(alerts.id, alert.id)).run();
        await sleep(PACE_MS);
      }
      if (cursor !== saved) {
        saved = cursor;
        await db.update(alerts).set({ cursor }).where(eq(alerts.id, alert.id)).run();
      }
    }
    await db.update(alerts).set({ status: 'sent', sentAt: nowSec() }).where(eq(alerts.id, alert.id)).run();
    done++;
  }
  return { sent, failed, skipped, done };
}

// The CVE to show in an alert: NVD's details, else the KEV entry, else the id.
async function alertCve(id) {
  const row = await db.select().from(cves).where(eq(cves.id, id)).get();
  if (row) return row;
  const k = await db.select().from(kev).where(eq(kev.cveId, id)).get();
  return k ? fromKev(k) : { id, description: '', score: null, severity: null, bugTypes: [], software: [], pocRefs: [] };
}

// The alert as a CVE card widget, for private chats: its kind on top, the KEV
// entry and EPSS score it was sent with.
function alertWidget(alert, cve, locale) {
  const s = alert.signals ?? {};
  return cveWidget(cve, locale, {
    kev: s.kev ?? null,
    epss: s.epss ?? null,
    pocAt: s.pocs?.length ? alert.createdAt : null,
    tag: tagLine(t(locale, alert.kind === 'trending' ? 'alert_trending' : 'alert_new')),
  });
}

// 'sent', 'failed' (skip this chat) or 'retry' (rate limited: stop this run).
// Private chats get the widget when there is one, else (or when it fails) the text.
async function sendAlert(chatId, { text, reply_markup, widget }) {
  if (widget && isPrivateChat(chatId)) {
    try {
      if (await sendWidgetCard(chatId, { widget, keyboard: reply_markup?.inline_keyboard })) return 'sent';
    } catch (e) {
      console.warn('widget alert failed, sending text:', e.description ?? e.message);
    }
  }
  for (let attempt = 0; ; attempt++) {
    try {
      await api.sendMessage({
        chat_id: chatId, text, parse_mode: 'HTML', reply_markup, link_preview_options: { is_disabled: true },
      });
      return 'sent';
    } catch (e) {
      if (!(e instanceof BotApiError)) throw e;
      const wait = e.parameters?.retry_after;
      if (e.code === 429 && wait != null) {
        if (attempt === 0 && wait <= 3 && canWait()) {
          await sleep(wait * 1000);
          continue;
        }
        return 'retry';
      }
      if (e.code >= 500) return 'retry';
      if (e.parameters?.migrate_to_chat_id) await migrate(chatId, e.parameters.migrate_to_chat_id);
      else if (isGone(e)) await setActive(chatId, false);
      console.warn('alert not sent to', chatId, e.description);
      return 'failed';
    }
  }
}
