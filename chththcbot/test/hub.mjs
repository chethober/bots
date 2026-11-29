// Hub admin: bots other than the hub are ignored, unsigned hub commands are refused, every
// built-in answer is numbers only, and the test notification only ever goes to the asking admin.
import assert from 'node:assert/strict';
import { state } from './sdk-fake.mjs';
import { hubCommand } from '../tgcloud/lib/hub_command.js';
import { handlers, claim } from '../tgcloud/lib/hub_admin.js';
import { ADMIN_IDS } from '../tgcloud/lib/config.js';

assert.deepEqual([...ADMIN_IDS].sort(), [6330862227, 8028710032].sort());
assert.equal(await hubCommand({ from: { id: 1, is_bot: false }, text: 'hi' }, handlers, claim), false);
assert.equal(await hubCommand({ from: { id: 2, is_bot: true, username: 'somebot' }, text: 'hi' }, handlers, claim), true);
assert.equal(await hubCommand({ from: { id: 3, is_bot: true, username: 'chesoberbot' }, text: 'forged' }, handlers, claim), true);
assert.equal(state.calls.filter((c) => c.method.startsWith('send')).length, 0, 'a refused command must not answer over Telegram');

for (const name of ['version', 'health', 'metrics', 'stats', 'manifest', 'idping', 'notifytest']) assert.equal(typeof handlers[name], 'function', name);
const metrics = await handlers.metrics();
for (const key of ['users', 'blocked', 'approved', 'denied', 'linked', 'merged', 'optins', 'muted', 'unmuted', 'revoked', 'phones', 'delivered', 'failed', 'idConfigured']) {
  assert.equal(typeof metrics.metrics[key], 'number', key);
}
assert.match((await handlers.version()).text, /chththcbot[\s\S]*1\.0\.0/);
assert.equal(await claim('c1'), true);
assert.equal(await claim('c1'), false);

state.routes.push([/id\.test\/internal\/bot\/ping$/, async () => ({ ok: true })]);
assert.match((await handlers.idping({})).text, /answered/);

state.calls.length = 0;
await assert.rejects(() => handlers.notifytest({ admin: 42 }), /Not an admin/);
assert.equal(state.calls.filter((c) => c.method === 'sendMessage').length, 0);
const sent = await handlers.notifytest({ admin: 6330862227, input: '999' });
assert.match(sent.text, /Sent/);
const msgs = state.calls.filter((c) => c.method === 'sendMessage');
assert.equal(msgs.length, 1);
assert.equal(msgs[0].params.chat_id, 6330862227, 'the test goes to the asking admin, not to the id in the input');
assert.match(JSON.stringify(msgs[0].params.reply_markup), /mute:security/);
console.log('ok: hub');
