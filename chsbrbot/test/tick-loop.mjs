//   node test/tick-loop.mjs
import assert from 'node:assert/strict';
import {
  parseTickOutput, nvdWaitMs, shouldContinue, isWallTimerKill, deliveryFailed, stripAnsi,
} from '../scripts/tick-loop.mjs';

// Real `tgcloud run` format from actions/runs/52445128147: JSON5, not JSON.
const real = `
> tick({})
- Running...
< {at:'2026-12-29T03:59:09.972Z',errors:['deliver: setTimeout is not defined'],kev:'fresh',poll:{fetched:433,queued:106},trending:{candidates:75,queued:10},enrich:{pending:10,ready:0,backlog:5},follows:{refreshed:0},updates:{checked:0,sent:0},digests:{due:0,sent:0},ms:2956}  2972ms
`;
const parsed = parseTickOutput(real);
assert.equal(parsed.poll.fetched, 433);
assert.equal(parsed.poll.queued, 106);
assert.deepEqual(parsed.errors, ['deliver: setTimeout is not defined']);
assert.equal(parsed.kev, 'fresh');
assert.throws(() => JSON.parse("{at:'2026-12-29T03:59:09.972Z'}"));

const ansi = '\u001b[36m< \u001b[39m\u001b[1m{more:true,kev:\'50/1861 entries\',errors:[],deliver:{sent:8,more:true}}\u001b[22m\u001b[2m  2100ms\u001b[22m\n';
assert.equal(parseTickOutput(ansi).deliver.sent, 8);
assert.equal(parseTickOutput(ansi).kev, '50/1861 entries');
assert.equal(stripAnsi(ansi).includes('\u001b'), false);

const nested = `< {at:'2026-12-29T00:00:00.000Z',errors:[],more:true,nvd:1,deliver:{sent:8,more:true,skipped:0},poll:{fetched:100,queued:12,partial:true}}  1800ms`;
assert.equal(parseTickOutput(nested).poll.partial, true);
assert.equal(parseTickOutput('no object here'), null);
assert.equal(parseTickOutput("< hello 'world'  1200ms"), null);

assert.equal(nvdWaitMs({ hasKey: false, usedNvd: true, elapsedMs: 2000 }), 4500);
assert.equal(nvdWaitMs({ hasKey: false, usedNvd: false, elapsedMs: 2000 }), 0);
assert.equal(nvdWaitMs({ hasKey: true, usedNvd: true, elapsedMs: 2000 }), 0);

const state = { ticks: 1, maxTicks: 36, sends: 8, maxSends: 160, deadline: Date.now() + 60_000 };
assert.equal(shouldContinue({ more: true }, state), true);
assert.equal(shouldContinue({ more: false }, state), false);
assert.equal(shouldContinue({ more: true }, { ...state, sends: 160 }), false);

assert.equal(isWallTimerKill('✗ Terminated: Wall timer exceeded  3002ms'), true);
assert.equal(isWallTimerKill(real), false);
assert.equal(deliveryFailed(parsed), true, 'a deliver step error fails the job');
assert.equal(deliveryFailed({ errors: ['poll: NVD API 503'], deliver: { sent: 2 } }), false);
assert.equal(deliveryFailed({ errors: [], deliver: { retry: true, more: true } }), true);

console.log('ok: tick loop parsing of real tgcloud output, NVD pacing, failure classes');
