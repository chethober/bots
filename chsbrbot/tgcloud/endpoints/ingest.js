// endpoints/ingest.js — store curated write-ups for the daily/weekly digest.
// Called from GitHub Actions:
//   npx tgcloud run endpoints/ingest "$(cat ingest.json)"
//
// Instant chats never get a push for these items. Mini App calls carry
// initData and are refused, same as endpoints/tick.js.

import { EndpointError } from 'sdk';
import { ingestWriteups } from '../lib/writeups.js';

export default async function (input, ctx) {
  if (ctx?.initData) throw new EndpointError('Not available', { code: 'FORBIDDEN' });
  return ingestWriteups(input ?? {});
}
