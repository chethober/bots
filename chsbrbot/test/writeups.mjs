// Ingest parsing, dedupe keys, ticker skip, and digest formatting with write-ups.
//   node --import ./test/register.mjs test/writeups.mjs
import assert from 'node:assert/strict';
import ingest from '../tgcloud/endpoints/ingest.js';
import { digestMessage } from '../tgcloud/lib/format.js';
import { LOCALES } from '../tgcloud/lib/i18n.js';
import {
  parseWriteup, parseIngest, writeupKey, tickerCovers, wantsWriteup, normUrl,
} from '../tgcloud/lib/writeups.js';
import { EndpointError } from 'sdk';

const blog = {
  kind: 'blog', title: 'PortSwigger SSRF chain', url: 'https://portswigger.net/research/ssrf-chain',
  summary: 'A chained SSRF.', source: 'PortSwigger Research', published: '2026-12-18',
};
const ghsa = {
  kind: 'advisory', title: 'Acme XSS', url: 'https://github.com/acme/app/security/advisories/GHSA-aaaa-bbbb-cccc',
  ghsa_id: 'GHSA-hrxw-jjj6-2g2j', cve_id: 'CVE-2026-10001', summary: 'Stored XSS.',
};
const h1 = {
  kind: 'hackerone', title: 'IDOR on invoices', url: 'https://hackerone.com/reports/123456',
  h1_id: '123456', summary: 'Invoice IDOR.',
};

assert.equal(normUrl('https://WWW.Example.com/a/?utm_source=x&id=1'), 'example.com/a?id=1');
assert.equal(writeupKey(ghsa), 'ghsa:GHSA-HRXW-JJJ6-2G2J');
assert.equal(writeupKey(h1), 'h1:123456');
assert.equal(writeupKey(blog), 'url:portswigger.net/research/ssrf-chain');

assert.equal(parseWriteup({ title: 'x' }).error, 'url must be http(s)');
assert.equal(parseWriteup({ url: 'https://example.com' }).error, 'title is required');
assert.equal(parseWriteup(blog).row.kind, 'blog');
assert.equal(parseWriteup({ ...blog, kind: 'nope' }).row.kind, 'blog');

const parsed = parseIngest({ items: [blog, blog, ghsa, { title: 'bad' }] });
assert.equal(parsed.rows.length, 2, 'duplicate keys in one batch collapse');
assert.equal(parsed.errors.length, 1);
assert.equal(parseIngest({ items: Array.from({ length: 21 }, (_, i) => ({ ...blog, url: `https://example.com/${i}` })) }).error,
  'at most 20 items');
assert.deepEqual(parseIngest({ items: [] }).rows, []);
assert.deepEqual(parseIngest({}).rows, []);
assert.equal(parseIngest({ items: [] }).errors.length, 0);

assert.ok(tickerCovers('advisory', 'CVE-2026-10001', new Set(['CVE-2026-10001'])));
assert.ok(tickerCovers('hackerone', 'CVE-2026-10001', new Set(['CVE-2026-10001'])));
assert.ok(!tickerCovers('blog', 'CVE-2026-10001', new Set(['CVE-2026-10001'])), 'blogs still ingest');
assert.ok(!tickerCovers('advisory', 'CVE-2026-10001', new Set()), 'uncovered GHSA is kept');
assert.ok(!tickerCovers('advisory', null, new Set(['CVE-2026-10001'])));

assert.ok(wantsWriteup({}, parseWriteup(blog).row));
assert.ok(wantsWriteup({ watch: ['portswigger'] }, parseWriteup(blog).row));
assert.ok(!wantsWriteup({ watch: ['nginx'] }, parseWriteup(blog).row));

await assert.rejects(() => ingest({ items: [blog] }, { initData: { user: { id: 1 } } }), EndpointError);

const notes = [
  { title: 'PortSwigger SSRF chain', url: blog.url, summary: 'A chained SSRF.', source: 'PortSwigger Research', cveId: null },
  { title: 'Acme XSS', url: ghsa.url, summary: 'Stored XSS.', source: 'GHSA', cveId: 'CVE-2026-10001' },
];
const cve = { id: 'CVE-2024-3094', score: 10, severity: 'CRITICAL', description: 'xz backdoor', software: ['tukaani/xz'] };

for (const locale of LOCALES) {
  const onlyNotes = digestMessage([], 'daily', locale, notes);
  assert.match(onlyNotes.text, /📝/);
  assert.ok(onlyNotes.text.includes('PortSwigger SSRF chain'));
  assert.ok(onlyNotes.text.includes(blog.url));
  assert.ok(!onlyNotes.reply_markup);

  const mixed = digestMessage([{ cve, kinds: ['new'] }], 'weekly', locale, notes);
  assert.ok(mixed.text.includes('CVE-2024-3094'));
  assert.ok(mixed.text.includes('Acme XSS'));
  assert.ok(mixed.text.length < 4096);

  const many = digestMessage([], 'daily', locale, Array.from({ length: 14 }, (_, i) => ({
    title: `Write-up ${i} <script>`, url: `https://example.com/${i}`, summary: 'a & b', source: 'Lab',
  })));
  assert.ok(!many.text.includes('<script>'));
  assert.ok(many.text.includes('&amp;') || many.text.includes('a &amp; b') || many.text.includes('&lt;script&gt;'));
}

console.log('ok: write-up ingest parsing, dedupe, ticker skip, digest formatting');
