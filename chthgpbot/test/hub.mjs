// Hub admin: bots other than the hub are ignored, unsigned hub commands are refused, and every
// built-in answer is numbers only.
import assert from 'node:assert/strict';
import { state } from './sdk-fake.mjs';
import { hubCommand } from '../tgcloud/lib/hub_command.js';
import { handlers, claim } from '../tgcloud/lib/hub_admin.js';

assert.equal(await hubCommand({ from: { id: 1, is_bot: false }, text: 'hi' }, handlers, claim), false);
assert.equal(await hubCommand({ from: { id: 2, is_bot: true, username: 'somebot' }, text: 'hi' }, handlers, claim), true);
assert.equal(await hubCommand({ from: { id: 3, is_bot: true, username: 'chesoberbot' }, text: 'forged' }, handlers, claim), true);
assert.equal(state.calls.filter((c) => c.method.startsWith('send')).length, 0, 'a refused command must not answer over Telegram');

for (const name of ['version', 'health', 'metrics', 'stats', 'manifest']) assert.equal(typeof handlers[name], 'function', name);
const metrics = await handlers.metrics();
for (const key of ['chats', 'poolMembers', 'expenses', 'events', 'pendingReminders', 'lists', 'notes', 'activeWarnings', 'openReports']) {
  assert.equal(typeof metrics.metrics[key], 'number', key);
}
assert.match((await handlers.version()).text, /chthgpbot[\s\S]*1\.0\.0/);
assert.equal(await claim('c1'), true);
assert.equal(await claim('c1'), false);
console.log('ok: hub');
