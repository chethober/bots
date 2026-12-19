// Curated write-ups ingested for daily/weekly digests. Instant alerts stay
// CVE-only: write-ups never go out as they arrive (lib/digest.js).

import { db } from 'sdk';
import { and, eq, gt, lte } from 'sdk/db';
import { alerts, writeups } from '../schema.js';
import { watchOf, watchMatches } from './filters.js';

export const KINDS = ['blog', 'advisory', 'hackerone'];
const MAX_ITEMS = 20;
const MAX_TITLE = 180;
const MAX_SUMMARY = 400;
const MAX_URL = 500;

export function normUrl(u) {
  if (!u) return '';
  try {
    const p = new URL(String(u).trim());
    let host = p.hostname.toLowerCase();
    if (host.startsWith('www.')) host = host.slice(4);
    const path = decodeURIComponent(p.pathname || '').replace(/\/+$/, '');
    const keep = [...p.searchParams.entries()].filter(([k]) => !k.toLowerCase().startsWith('utm_'));
    const q = keep.length ? `?${new URLSearchParams(keep)}` : '';
    return host + path + q;
  } catch {
    return String(u).trim().toLowerCase();
  }
}

export function writeupKey(item) {
  const ghsa = String(item?.ghsa_id ?? item?.ghsaId ?? '').trim().toUpperCase();
  if (/^GHSA(?:-[23456789CFGHJMPQRVWX]{4}){3}$/.test(ghsa)) return `ghsa:${ghsa}`;
  const h1 = String(item?.h1_id ?? item?.h1Id ?? '').trim();
  if (/^\d+$/.test(h1)) return `h1:${h1}`;
  const url = normUrl(item?.url);
  return url ? `url:${url}` : '';
}

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// Validate and normalise one ingest item. Returns { error } or { row }.
export function parseWriteup(item) {
  if (!item || typeof item !== 'object') return { error: 'item must be an object' };
  const url = clip(item.url, MAX_URL);
  if (!/^https?:\/\//i.test(url)) return { error: 'url must be http(s)' };
  const title = clip(item.title, MAX_TITLE);
  if (!title) return { error: 'title is required' };
  const kind = KINDS.includes(item.kind) ? item.kind : 'blog';
  const key = writeupKey({ ...item, url });
  if (!key) return { error: 'could not build a dedupe key' };
  const cve = String(item.cve_id ?? item.cveId ?? '').trim().toUpperCase();
  return {
    row: {
      key,
      kind,
      title,
      url,
      summary: clip(item.summary, MAX_SUMMARY) || null,
      source: clip(item.source, 80) || null,
      cveId: /^CVE-\d{4}-\d{4,7}$/.test(cve) ? cve : null,
      ghsaId: key.startsWith('ghsa:') ? key.slice(5) : (clip(item.ghsa_id ?? item.ghsaId, 30) || null),
      h1Id: key.startsWith('h1:') ? key.slice(3) : (clip(item.h1_id ?? item.h1Id, 20) || null),
      severity: clip(item.severity, 20) || null,
      published: /^\d{4}-\d{2}-\d{2}$/.test(item.published ?? '') ? item.published : null,
    },
  };
}

export function parseIngest(input) {
  const items = Array.isArray(input?.items) ? input.items : [];
  if (items.length > MAX_ITEMS) return { error: `at most ${MAX_ITEMS} items` };
  const rows = [];
  const errors = [];
  const seen = new Set();
  for (const [i, item] of items.entries()) {
    const parsed = parseWriteup(item);
    if (parsed.error) {
      errors.push(`items[${i}]: ${parsed.error}`);
      continue;
    }
    if (seen.has(parsed.row.key)) continue;
    seen.add(parsed.row.key);
    rows.push(parsed.row);
  }
  return { rows, errors, date: input?.date ?? null, dryRun: Boolean(input?.dry_run) };
}

// GHSA / HackerOne items whose CVE the NVD/KEV ticker already alerted are skipped.
export function tickerCovers(kind, cveId, alertedCves) {
  if (kind === 'blog' || !cveId) return false;
  return alertedCves.has(cveId);
}

export function wantsWriteup(chat, item) {
  const watch = watchOf(chat);
  if (!watch.length) return true;
  const fake = {
    software: [item.source, item.cveId, item.ghsaId].filter(Boolean),
    description: `${item.title ?? ''} ${item.summary ?? ''} ${item.url ?? ''}`,
  };
  return watch.some((w) => watchMatches(fake, w));
}

async function alertedCveSet(ids) {
  const want = [...new Set(ids.filter(Boolean))];
  if (!want.length) return new Set();
  const rows = await db.select({ cveId: alerts.cveId }).from(alerts).all();
  return new Set(rows.map((r) => r.cveId).filter((id) => want.includes(id)));
}

export async function ingestWriteups(input) {
  const parsed = parseIngest(input);
  if (parsed.error) return { ok: false, error: parsed.error };
  const now = Math.floor(Date.now() / 1000);
  const covered = await alertedCveSet(parsed.rows.map((r) => r.cveId));
  const inserted = [];
  const skipped = [];
  for (const row of parsed.rows) {
    if (tickerCovers(row.kind, row.cveId, covered)) {
      skipped.push({ key: row.key, reason: 'ticker already covers this CVE' });
      continue;
    }
    const existing = await db.select({ id: writeups.id }).from(writeups).where(eq(writeups.key, row.key)).get();
    if (existing) {
      skipped.push({ key: row.key, reason: 'duplicate' });
      continue;
    }
    if (!parsed.dryRun) {
      await db.insert(writeups).values({ ...row, ingestedAt: now }).onConflictDoNothing().run();
    }
    inserted.push(row.key);
  }
  return {
    ok: parsed.errors.length === 0,
    dry_run: parsed.dryRun,
    inserted: inserted.length,
    skipped: skipped.length,
    keys: inserted,
    skipped_detail: skipped,
    errors: parsed.errors,
  };
}

export async function writeupsBetween(from, to) {
  return db.select().from(writeups)
    .where(and(gt(writeups.ingestedAt, from), lte(writeups.ingestedAt, to)))
    .all();
}
