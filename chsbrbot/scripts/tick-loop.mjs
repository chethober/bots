// Run several tgcloud tick passes in one GitHub Actions job. Each isolate pass
// is capped at ~3 s; GitHub often starts this workflow only a few times a day,
// so one call is not enough to fetch and deliver the CVEs found in that run.
//
//   node scripts/tick-loop.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOCK_WAIT_MS, NVD_GAP_KEY_MS, NVD_GAP_MS, WALL_TIMER_RETRIES,
  WORKFLOW_BUDGET_MS, WORKFLOW_MAX_SENDS, WORKFLOW_MAX_TICKS,
} from '../tgcloud/lib/runtime.js';

const require = createRequire(import.meta.url);
const JSON5 = require('json5');

function hasNvdKey() {
  try {
    return /export const NVD_API_KEY = "[^"]+"/.test(readFileSync(new URL('../tgcloud/lib/secrets.js', import.meta.url), 'utf8'));
  } catch {
    return false;
  }
}

export function stripAnsi(text) {
  return String(text).replace(/\u001b\[[0-9;]*m/g, '');
}

// `tgcloud run` prints the return value with JSON5.stringify: unquoted keys,
// single-quoted strings, optional ANSI, then a dim duration. It is not JSON.
export function parseTickOutput(text) {
  const lines = stripAnsi(text).split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    const m = /^<\s*(.*?)(?:\s+\d+ms)?$/.exec(line);
    if (!m) continue;
    const raw = m[1].trim();
    if (!raw.startsWith('{')) continue;
    try { return JSON5.parse(raw); } catch { /* keep looking */ }
  }
  return null;
}

export function nvdWaitMs({ hasKey, usedNvd, elapsedMs }) {
  if (!usedNvd) return 0;
  const gap = hasKey ? NVD_GAP_KEY_MS : NVD_GAP_MS;
  return Math.max(0, gap - elapsedMs);
}

export function shouldContinue(report, state) {
  if (!report || report.skipped) return state.ticks < state.maxTicks;
  if (state.ticks >= state.maxTicks) return false;
  if (state.sends >= state.maxSends) return false;
  if (Date.now() >= state.deadline) return false;
  return !!report.more;
}

export function isWallTimerKill(text) {
  return /Wall timer exceeded/i.test(stripAnsi(text));
}

export function deliveryFailed(report) {
  if (!report) return false;
  if (report.deliver?.retry) return true;
  return (report.errors ?? []).some((e) => /^(deliver|updates|digests):/.test(e));
}

function runTick(input) {
  const started = Date.now();
  const res = spawnSync('npx', ['tgcloud', 'run', 'endpoints/tick', JSON5.stringify(input)], {
    encoding: 'utf8',
    env: process.env,
  });
  const out = `${res.stdout ?? ''}${res.stderr ?? ''}`;
  process.stdout.write(out);
  return { res, out, report: parseTickOutput(out), elapsedMs: Date.now() - started };
}

function sleep(ms) {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

async function main() {
  const started = Date.now();
  const state = {
    ticks: 0,
    sends: 0,
    maxTicks: WORKFLOW_MAX_TICKS,
    maxSends: WORKFLOW_MAX_SENDS,
    deadline: started + WORKFLOW_BUDGET_MS,
  };
  let last = null;
  let failed = false;
  let wallKills = 0;
  let skipPoll = false;
  let skipTrending = false;
  while (state.ticks < state.maxTicks && Date.now() < state.deadline && state.sends < state.maxSends) {
    const { res, out, report, elapsedMs } = runTick({ skipPoll, skipTrending });
    state.ticks++;
    if (res.status !== 0 || !report) {
      if (isWallTimerKill(out) && wallKills < WALL_TIMER_RETRIES) {
        wallKills++;
        console.error(`tick killed by the wall timer (${wallKills}/${WALL_TIMER_RETRIES}); retrying`);
        sleep(LOCK_WAIT_MS);
        continue;
      }
      failed = true;
      last = report;
      break;
    }
    last = report;
    state.sends += report.deliver?.sent ?? 0;
    if (report.poll && !report.poll.partial && !report.poll.skipped && !report.poll.deferred) skipPoll = true;
    if (report.trending && !report.trending.deferred && !report.trending.skipped) skipTrending = true;
    if (report.errors?.length) console.error('tick errors:', report.errors.join('; '));
    if (!shouldContinue(report, state)) break;
    if (report.skipped) sleep(2000);
    else sleep(nvdWaitMs({ hasKey: hasNvdKey(), usedNvd: (report.nvd ?? 0) > 0, elapsedMs }));
  }
  console.log(JSON.stringify({ ticks: state.ticks, sends: state.sends, wallKills, last }, null, 0));
  if (failed || deliveryFailed(last)) process.exit(1);
  if (last?.more && state.sends < state.maxSends && state.ticks >= state.maxTicks) {
    console.error('tick loop stopped with work remaining');
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
