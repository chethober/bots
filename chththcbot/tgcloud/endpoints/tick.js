// endpoints/tick.js — sends the notifications CHTH ID queued for this bot (lib/outbox.js). Only
// used if CHTH ID chooses the pull path; by default it sends them itself and there is nothing
// to do. tgcloud has no cron, so a workflow would call it (.github/workflows/chththcbot-tick.yml,
// run by hand until then):
//
//   npx tgcloud run endpoints/tick '{}'
//
// Only for `tgcloud run`: calls from a Mini App carry initData and are refused.

import { EndpointError } from 'sdk';
import { drain } from '../lib/outbox.js';

export default async function (input, ctx) {
  if (ctx?.initData) throw new EndpointError('Not available', { code: 'FORBIDDEN' });
  return drain();
}
