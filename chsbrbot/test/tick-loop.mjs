//   node test/tick-loop.mjs
import assert from 'node:assert/strict';
import { parseTickOutput, nvdWaitMs, shouldContinue } from '../scripts/tick-loop.mjs';

const sample = `
> tick({})
- Running...
< {"at":"2026-12-29T00:00:00.000Z","errors":[],"more":true,"nvd":1,"deliver":{"sent":8,"more":true}}  2100ms
`;
assert.deepEqual(parseTickOutput(sample).deliver.sent, 8);
assert.equal(parseTickOutput('no json here'), null);

assert.equal(nvdWaitMs({ hasKey: false, usedNvd: true, elapsedMs: 2000 }), 4500);
assert.equal(nvdWaitMs({ hasKey: false, usedNvd: false, elapsedMs: 2000 }), 0);
assert.equal(nvdWaitMs({ hasKey: true, usedNvd: true, elapsedMs: 2000 }), 0);

const state = { ticks: 1, maxTicks: 36, sends: 8, maxSends: 160, deadline: Date.now() + 60_000 };
assert.equal(shouldContinue({ more: true }, state), true);
assert.equal(shouldContinue({ more: false }, state), false);
assert.equal(shouldContinue({ more: true }, { ...state, sends: 160 }), false);

console.log('ok: tick loop parsing, NVD pacing, continue conditions');
