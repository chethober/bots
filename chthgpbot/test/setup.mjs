// The bot profile fits Telegram's limits and the menus list only commands the bot answers.
import assert from 'node:assert/strict';
import { state } from './sdk-fake.mjs';
import setup, { ADMIN_COMMANDS, MEMBER_COMMANDS, PROFILE } from '../tgcloud/endpoints/setup.js';
import { COMMANDS } from '../tgcloud/lib/group.js';
import { LOCALES } from '../tgcloud/lib/i18n.js';

for (const l of LOCALES) {
  const [description, short] = PROFILE[l];
  assert.ok(description.length <= 512, `${l} description is ${description.length} characters`);
  assert.ok(short.length <= 120 && short.endsWith('| @chthober'), `${l} short description`);
  const member = MEMBER_COMMANDS[l].map(([c]) => c);
  const admin = ADMIN_COMMANDS[l].map(([c]) => c);
  assert.deepEqual(member, MEMBER_COMMANDS.en.map(([c]) => c), `${l} member menu matches en`);
  assert.deepEqual(admin, ADMIN_COMMANDS.en.map(([c]) => c), `${l} admin menu matches en`);
  for (const [command, text] of [...MEMBER_COMMANDS[l], ...ADMIN_COMMANDS[l]]) {
    assert.match(command, /^[a-z0-9_]{1,32}$/);
    assert.ok(COMMANDS[command], `/${command} is in the menu but the bot does not answer it`);
    assert.ok(text.length >= 3 && text.length <= 256, `${l} /${command} description length`);
  }
}
await assert.rejects(() => setup({}, { initData: 'x' }), /Not available/);
const out = await setup({}, {});
assert.equal(out.done.length, 7);
assert.equal(state.calls.filter((c) => c.method === 'setMyCommands').length, 12);
assert.equal(state.calls.filter((c) => c.method === 'setMyCommands').every((c) => c.params.commands.length <= 100), true);
console.log('ok: setup');
