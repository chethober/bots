// Scheduler entry point (the platform has no cron). GitHub Actions runs
//   npx tgcloud run endpoints/tick '{}'
// every ~10 minutes. Mini App calls always carry verified init data, so
// refusing those keeps the endpoint reachable only through the CLI.
import { EndpointError } from 'sdk';
import { runTick } from '../lib/scheduler.js';
import { TICK_MAX_SENDS } from '../lib/runtime.js';

export default async function (input, ctx) {
  if (ctx?.initData) throw new EndpointError('Not available', { code: 'FORBIDDEN' });
  // Return the report even when a step failed: progress is already saved, and
  // the workflow loop uses `more` / `errors` to decide whether to continue.
  return runTick({
    maxSends: Number(input?.maxSends) || TICK_MAX_SENDS,
    skipPoll: !!input?.skipPoll,
    skipTrending: !!input?.skipTrending,
  });
}
