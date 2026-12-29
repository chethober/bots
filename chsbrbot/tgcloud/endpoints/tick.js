// Scheduler entry point (the platform has no cron). GitHub Actions runs
//   npx tgcloud run endpoints/tick '{}'
// every ~10 minutes. Mini App calls always carry verified init data, so
// refusing those keeps the endpoint reachable only through the CLI.
import { EndpointError } from 'sdk';
import { runTick } from '../lib/scheduler.js';
import { TICK_MAX_SENDS } from '../lib/runtime.js';

export default async function (input, ctx) {
  if (ctx?.initData) throw new EndpointError('Not available', { code: 'FORBIDDEN' });
  const report = await runTick({ maxSends: Number(input?.maxSends) || TICK_MAX_SENDS });
  // `tgcloud run` exits 0 whenever the endpoint returns, even if a step failed.
  // Surface delivery errors so the scheduled workflow is not marked successful.
  if (report.errors?.length) throw new Error(report.errors.join('; '));
  return report;
}
