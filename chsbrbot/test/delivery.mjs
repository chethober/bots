// Scheduler delivery: no setTimeout, widget fallback, one bad chat, send caps.
//   node --import ./test/no-runtime-globals.mjs --import ./test/register-memory.mjs test/delivery.mjs
import assert from 'node:assert/strict';
import {
  BotApiError, dump, resetApi, resetStore, seed, sent, setChatMessageError, setWidgetError, apiCalls, setFetch,
} from './sdk-memory.mjs';
import { runTick, workRemains } from '../tgcloud/lib/scheduler.js';
import { sleep, canWait } from '../tgcloud/lib/runtime.js';
import { signalsFor } from '../tgcloud/lib/signals.js';
import { resetWidgets } from '../tgcloud/lib/widgets/index.js';
import { sendWidgetCard } from '../tgcloud/lib/widgets/index.js';

assert.equal(typeof setTimeout, 'undefined', 'tests run without setTimeout');
assert.equal(canWait(), false);
await sleep(40);

const now = Date.now();
const cve = {
  id: 'CVE-2026-1000',
  description: 'A critical issue in Example.',
  score: 9.8,
  severity: 'CRITICAL',
  vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
  pocRefs: [],
  categories: [],
  bugTypes: ['RCE'],
  software: ['example/app'],
  published: '2026-12-28T00:00:00.000',
  updatedAt: Math.floor(now / 1000),
};

function baseState({ chats, alerts } = {}) {
  resetStore();
  resetApi();
  resetWidgets();
  setFetch(async () => ({
    ok: true,
    status: 200,
    async json() { return { vulnerabilities: [], totalResults: 0, items: [], data: [] }; },
    async text() { return ''; },
  }));
  seed('settings', [
    { key: 'lock', value: '0' },
    { key: 'seeded', value: String(now) },
    { key: 'kev_loaded', value: String(now) },
    { key: 'nvd_cursor', value: String(now) },
  ]);
  seed('cves', [cve]);
  seed('kev', []);
  seed('follows', []);
  seed('writeups', []);
  seed('chats', chats ?? [
    { id: 11, type: 'private', active: true, locale: 'en', mode: null, level: null, watch: null },
    { id: 22, type: 'private', active: true, locale: 'en', mode: null, level: null, watch: null },
    { id: -100, type: 'channel', active: true, locale: 'en', mode: null, level: null, watch: null },
  ]);
  seed('alerts', alerts ?? [{
    id: 1, cveId: cve.id, kind: 'new', status: 'sending', signals: null, tries: 0, cursor: null, createdAt: Math.floor(now / 1000),
  }]);
}

{
  baseState();
  setWidgetError(new BotApiError('Bad Request: INPUT_MEDIA_WIDGET_NOT_ALLOWED'));
  const report = await runTick({ budgetMs: 2000, maxSends: 8 });
  assert.equal(report.errors.length, 0, report.errors.join('; '));
  assert.equal(report.deliver.sent, 3, 'every chat gets the alert');
  assert.equal(dump('alerts')[0].status, 'sent');
  assert.equal(sent.filter((m) => m.type === 'text').length, 3, 'text cards are accepted after widgets are refused');
  assert.ok(apiCalls.some((c) => c.method === 'sendWidget'), 'a private chat still tries the widget first');
  const texts = sent.filter((m) => m.type === 'text').map((m) => m.chat_id).sort((a, b) => a - b);
  assert.deepEqual(texts, [-100, 11, 22]);
}

{
  baseState();
  setWidgetError(new BotApiError('Bad Request: INPUT_MEDIA_WIDGET_NOT_ALLOWED'));
  setChatMessageError(11, new BotApiError('Bad Request: message is too long'));
  const report = await runTick({ budgetMs: 2000, maxSends: 8 });
  assert.equal(report.deliver.failed, 1);
  assert.equal(report.deliver.sent, 2, 'one bad card does not block the rest');
  assert.equal(dump('alerts')[0].status, 'sent');
  assert.deepEqual(sent.filter((m) => m.type === 'text').map((m) => m.chat_id).sort((a, b) => a - b), [-100, 22]);
}

{
  baseState();
  setWidgetError(new BotApiError('Bad Request: INPUT_MEDIA_WIDGET_NOT_ALLOWED'));
  setChatMessageError(11, new Error('network down'));
  const report = await runTick({ budgetMs: 2000, maxSends: 8 });
  assert.equal(report.deliver.retry, true);
  assert.equal(dump('alerts')[0].status, 'sending', 'a transient outage leaves the alert queued');
  assert.equal(dump('alerts')[0].cursor, -100, 'the cursor stays on the last successful chat');
  assert.deepEqual(sent.filter((m) => m.type === 'text').map((m) => m.chat_id), [-100]);
}

{
  baseState({
    chats: Array.from({ length: 12 }, (_, i) => ({
      id: i + 1, type: 'private', active: true, locale: 'en', mode: null, level: null, watch: null,
    })),
  });
  setWidgetError(new BotApiError('Bad Request: INPUT_MEDIA_WIDGET_NOT_ALLOWED'));
  const report = await runTick({ budgetMs: 2000, maxSends: 8 });
  assert.equal(report.deliver.sent, 8, 'a run does not flood every chat at once');
  assert.equal(report.deliver.more, true);
  const alert = dump('alerts')[0];
  assert.equal(alert.status, 'sending', 'pending chats stay queued');
  assert.equal(alert.cursor, 8);
  const again = await runTick({ budgetMs: 2000, maxSends: 8 });
  assert.equal(again.deliver.sent, 4);
  assert.equal(dump('alerts')[0].status, 'sent');
  assert.equal(sent.filter((m) => m.type === 'text').length, 12, 'the backlog is delivered without duplicates');
}

{
  baseState();
  const report = await runTick({ budgetMs: -1, maxSends: 8 });
  assert.equal(dump('alerts')[0].status, 'sending', 'a run out of time leaves the alert pending');
  assert.equal(sent.length, 0);
  assert.ok(!report.deliver || report.deliver.more || report.deliver.sent === 0);
}

{
  resetApi();
  resetWidgets();
  setWidgetError(new BotApiError('Bad Request: INPUT_MEDIA_WIDGET_NOT_ALLOWED'));
  const card = await sendWidgetCard(11, {
    widget: { kind: 'cve', data: { i: cve.id, t: 'x', s: 9.8, b: 4, bl: 'Critical', v: '' }, height: 120 },
    keyboard: [[{ text: 'NVD', url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-1000' }]],
  });
  assert.equal(card, null, 'a refused widget falls back');
  const again = await sendWidgetCard(22, {
    widget: { kind: 'cve', data: { i: cve.id, t: 'x', s: 9.8, b: 4, bl: 'Critical', v: '' }, height: 120 },
  });
  assert.equal(again, null);
  assert.equal(apiCalls.filter((c) => c.method === 'sendWidget').length, 1, 'later cards skip widgets after NOT_ALLOWED');
}

{
  const map = await signalsFor([cve.id], { live: true });
  assert.equal(map.get(cve.id).epss, null);
}

{
  baseState({ alerts: [] });
  setWidgetError(new BotApiError('Bad Request: INPUT_MEDIA_WIDGET_NOT_ALLOWED'));
  seed('settings', [
    { key: 'lock', value: '0' },
    { key: 'seeded', value: String(now) },
    { key: 'kev_loaded', value: String(now) },
    { key: 'nvd_cursor', value: String(now - 3600_000) },
  ]);
  setFetch(async (url) => ({
    ok: true,
    status: 200,
    async json() {
      if (String(url).includes('nvd.nist.gov')) {
        return {
          totalResults: 1,
          vulnerabilities: [{
            cve: {
              id: 'CVE-2026-2000',
              descriptions: [{ lang: 'en', value: 'A newly published critical bug.' }],
              metrics: { cvssMetricV31: [{ type: 'Primary', cvssData: { baseScore: 9.1, baseSeverity: 'CRITICAL', vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' } }] },
            },
          }],
        };
      }
      return { vulnerabilities: [], totalResults: 0, items: [], data: [] };
    },
    async text() { return ''; },
  }));
  const report = await runTick({ budgetMs: 2000, maxSends: 8 });
  assert.equal(report.poll?.queued, 1, 'poll queues the new CVE');
  assert.equal(report.deliver?.sent, 3, 'the same pass delivers the CVE it just queued');
  assert.equal(dump('alerts').find((a) => a.cveId === 'CVE-2026-2000')?.status, 'sent');
}

{
  baseState({
    alerts: [{
      id: 2, cveId: 'CVE-2026-3000', kind: 'trending', status: 'pending', signals: {}, tries: 0, cursor: null, createdAt: Math.floor(now / 1000),
    }],
  });
  seed('settings', [
    { key: 'lock', value: '0' },
    { key: 'seeded', value: String(now) },
    { key: 'kev_loaded', value: String(now) },
    { key: 'nvd_cursor', value: String(now - 3600_000) },
    { key: 'nvd_owner', value: 'poll' },
  ]);
  let nvdCalls = 0;
  setFetch(async (url) => ({
    ok: true,
    status: 200,
    async json() {
      if (String(url).includes('nvd.nist.gov')) {
        nvdCalls++;
        if (String(url).includes('cveId=')) {
          return {
            vulnerabilities: [{
              cve: {
                id: 'CVE-2026-3000',
                descriptions: [{ lang: 'en', value: 'Trending bug.' }],
                metrics: { cvssMetricV31: [{ type: 'Primary', cvssData: { baseScore: 8.8, baseSeverity: 'HIGH', vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' } }] },
              },
            }],
          };
        }
        return { totalResults: 0, vulnerabilities: [] };
      }
      return { vulnerabilities: [], totalResults: 0, items: [], data: [] };
    },
    async text() { return ''; },
  }));
  const report = await runTick({ budgetMs: 2000, maxSends: 8 });
  assert.equal(nvdCalls, 1, 'the single NVD request is reserved for enrich');
  assert.equal(report.enrich?.ready, 1, 'pending trending alerts are not starved by poll');
  assert.equal(dump('alerts').find((a) => a.cveId === 'CVE-2026-3000')?.status, 'sent');
}

{
  baseState({ alerts: [] });
  seed('settings', [
    { key: 'lock', value: '0' },
    { key: 'seeded', value: String(now) },
    { key: 'kev_loaded', value: String(now) },
    { key: 'nvd_cursor', value: String(now) },
    { key: 'nvd_owner', value: 'poll' },
  ]);
  seed('cves', [{ ...cve, updatedAt: Math.floor(now / 1000) - 13 * 3600 }]);
  seed('follows', [{ id: 1, chatId: 11, cveId: cve.id, state: {}, checkedAt: 0, createdAt: 1 }]);
  let nvdCalls = 0;
  setFetch(async (url) => ({
    ok: true,
    status: 200,
    async json() {
      if (String(url).includes('nvd.nist.gov')) nvdCalls++;
      return { vulnerabilities: [], totalResults: 0, items: [], data: [] };
    },
    async text() { return ''; },
  }));
  const report = await runTick({ budgetMs: 2000, maxSends: 8, skipPoll: true, skipTrending: true });
  assert.equal(report.poll?.skipped, true, 'later passes skip poll once the window is done');
  assert.equal(report.trending?.skipped, true);
  assert.equal(nvdCalls, 1, 'the leftover NVD request goes to follows');
  assert.equal(report.follows?.refreshed, 0);
}

{
  assert.equal(workRemains({ kev: 'fresh', poll: { fetched: 10 } }), true, 'skipped outbound work keeps the loop going');
  assert.equal(workRemains({
    deliver: { sent: 0 }, updates: { checked: 0, sent: 0 }, digests: { due: 0, sent: 0 },
  }), false);
}

console.log('ok: delivery without setTimeout, widget fallback, isolated failures, send cap');
