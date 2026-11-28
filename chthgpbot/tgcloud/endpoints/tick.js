// endpoints/tick.js — the clock. tgcloud has no cron, so a scheduled GitHub workflow
// (.github/workflows/chthgpbot-tick.yml) calls this every 5 minutes: it sends due reminders and
// birthdays, ends timed locks, removes newcomers who ran out of time, applies quiet hours and
// drops old message ids.
//
//   npx tgcloud run endpoints/tick '{}'
//
// Only for `tgcloud run`: calls from a Mini App carry initData and are refused.

import { EndpointError } from 'sdk';
import { tickAll } from '../lib/tick.js';

export default async function (input, ctx) {
  if (ctx?.initData) throw new EndpointError('Not available', { code: 'FORBIDDEN' });
  return tickAll();
}
