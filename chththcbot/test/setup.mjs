// The bot profile fits Telegram's limits and the menu lists only commands the bot answers.
import assert from 'node:assert/strict';
import { state } from './sdk-fake.mjs';
import setup, { COMMANDS, PROFILE } from '../tgcloud/endpoints/setup.js';
import { LOCALES } from '../tgcloud/lib/i18n.js';

const ANSWERED = new Set(['account', 'notifications', 'devices', 'about', 'language']);
for (const l of LOCALES) {
  const [description, short] = PROFILE[l];
  assert.ok(description.length <= 512, `${l} description is ${description.length} characters`);
  assert.ok(short.length <= 120 && short.endsWith('| @chthober'), `${l} short description`);
  assert.deepEqual(COMMANDS[l].map(([c]) => c), COMMANDS.en.map(([c]) => c), `${l} menu matches en`);
  for (const [command, text] of COMMANDS[l]) {
    assert.ok(ANSWERED.has(command), `/${command} is in the menu but the bot does not answer it`);
    assert.ok(text.length >= 3 && text.length <= 256, `${l} /${command} description length`);
  }
}
await assert.rejects(() => setup({}, { initData: 'x' }), /Not available/);
const out = await setup({}, {});
assert.equal(out.done.length, 7);
const menus = state.calls.filter((c) => c.method === 'setMyCommands');
assert.equal(menus.length, 6);
assert.ok(menus.every((c) => c.params.scope.type === 'all_private_chats'));
console.log('ok: setup');
