// Run several tgcloud tick passes in one GitHub Actions job. Each isolate pass
// is capped at ~3 s; GitHub often starts this workflow only a few times a day,
// so one call is not enough to fetch and deliver the CVEs found in that run.
//
//   node scripts/tick-loop.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NVD_GAP_KEY_MS, NVD_GAP_MS, WORKFLOW_BUDGET_MS, WORKFLOW_MAX_SENDS, WORKFLOW_MAX_TICKS,
} from '../tgcloud/lib/runtime.js';

function hasNvdKey() {
  try {
    return /export const NVD_API_KEY = "[^"]+"/.test(readFileSync(new URL('../tgcloud/lib/secrets.js', import.meta.url), 'utf8'));
  } catch {
    return false;
  }
}

export function parseTickOutput(text) {
  const lines = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].replace(/^<\s*/, '');
    const json = line.replace(/\s+\d+ms\s*$/, '');
    if (!json.startsWith('{')) continue;
    try { return JSON.parse(json); } catch { /* keep looking */ }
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

function runTick() {
  const started = Date.now();
  const res = spawnSync('npx', ['tgcloud', 'run', 'endpoints/tick', '{}'], {
    encoding: 'utf8',
    env: process.env,
  });
  const out = `${res.stdout ?? ''}${res.stderr ?? ''}`;
  process.stdout.write(out);
  return { res, report: parseTickOutput(out), elapsedMs: Date.now() - started };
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
  while (state.ticks < state.maxTicks && Date.now() < state.deadline && state.sends < state.maxSends) {
    const { res, report, elapsedMs } = runTick();
    state.ticks++;
    last = report;
    if (res.status !== 0 || !report) {
      failed = true;
      break;
    }
    state.sends += report.deliver?.sent ?? 0;
    if (report.errors?.length) console.error('tick errors:', report.errors.join('; '));
    if (!shouldContinue(report, state)) break;
    if (report.skipped) sleep(2000);
    else sleep(nvdWaitMs({ hasKey: hasNvdKey(), usedNvd: (report.nvd ?? 0) > 0, elapsedMs }));
  }
  console.log(JSON.stringify({ ticks: state.ticks, sends: state.sends, last }, null, 0));
  if (failed) process.exit(1);
  if (last?.more && state.sends < state.maxSends && state.ticks >= state.maxTicks) {
    console.error('tick loop stopped with work remaining');
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
