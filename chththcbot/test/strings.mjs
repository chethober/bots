// Every string exists in every language with the same placeholders and valid HTML, and every key
// the code asks for exists.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { STRINGS } from '../tgcloud/lib/strings.js';
import { BUTTONS, LOCALES } from '../tgcloud/lib/i18n.js';

const holders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const ALLOWED_TAGS = new Set(['b', 'i', 'code', 's', 'a']);

for (const [key, entry] of Object.entries(STRINGS)) {
  for (const l of LOCALES) assert.ok(typeof entry[l] === 'string' && entry[l].length, `${key}.${l} is missing`);
  const want = holders(entry.en);
  for (const l of LOCALES) {
    assert.equal(holders(entry[l]), want, `${key}.${l} has different placeholders than en`);
    const text = entry[l];
    assert.ok(!/&(?!amp;|lt;|gt;|quot;|#\d+;)/.test(text), `${key}.${l}: bare &`);
    const open = [];
    for (const m of text.matchAll(/<(\/?)(\w+)[^>]*>/g)) {
      assert.ok(ALLOWED_TAGS.has(m[2]), `${key}.${l}: tag <${m[2]}> is not allowed in Telegram HTML here`);
      if (m[1]) assert.equal(open.pop(), m[2], `${key}.${l}: unbalanced </${m[2]}>`);
      else open.push(m[2]);
    }
    assert.equal(open.length, 0, `${key}.${l}: unclosed tag`);
    assert.ok(!/<(?!\/?(b|i|code|s|a)\b)/.test(text), `${key}.${l}: bare <`);
  }
  assert.ok(entry.en.length <= 3800, `${key} is too long for one message`);
}
for (const [key, labels] of Object.entries(BUTTONS)) for (const l of LOCALES) assert.ok(labels[l], `button ${key}.${l}`);

// Button labels must fit Telegram's limits (a reply or inline button text has no hard cap, but long ones are cut).
for (const key of Object.keys(STRINGS).filter((k) => k.startsWith('btn_'))) {
  for (const l of LOCALES) assert.ok([...STRINGS[key][l].replace(/\{\w+\}/g, 'x'.repeat(24))].length <= 64, `${key}.${l} is over 64 characters`);
}

const dir = new URL('../tgcloud/', import.meta.url);
const files = ['lib', 'handlers', 'endpoints'].flatMap((d) => readdirSync(new URL(`${d}/`, dir)).filter((f) => f.endsWith('.js') && !/^(strings|tips|report|hub_command|hub_admin_kit|chth_)/.test(f)).map((f) => `${d}/${f}`));
const need = new Map();
const want = (key, where) => { if (!LOCALES.includes(key) && !need.has(key)) need.set(key, where); };
for (const f of files) {
  const src = readFileSync(new URL(f, dir), 'utf8');
  for (const m of src.matchAll(/\bt\(\s*(?:[^'()]*?,\s*)?'([a-z][a-z0-9_]*)'/g)) want(m[1], f);
  for (const m of src.matchAll(/'((?:toast|err|btn|scope|flag|m)_[a-z0-9_]+)'/g)) want(m[1], f);
}
for (const kind of ['shop_buyer', 'shop_seller', 'gym', 'security', 'cafetx', 'cafepromo', 'ordtrack', 'generic']) { want(`scope_${kind}`, 'scopes'); want(`m_${kind}`, 'scopes'); }
for (const c of ['not_found', 'expired', 'consumed', 'denied', 'rate', 'generic']) want(`err_${c}`, 'auth errors');
const missing = [...need].filter(([k]) => !STRINGS[k]).map(([k, w]) => `${k} (${w})`);
assert.deepEqual(missing, [], `strings the code uses but strings.js lacks: ${missing.join(', ')}`);
console.log(`ok: ${Object.keys(STRINGS).length} strings x ${LOCALES.length} languages, ${need.size} keys used`);
