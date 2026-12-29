// Telegram Serverless (tgcloud) runs modules in a V8 isolate that is not Node
// and not a browser. Measured production limits:
//   - no setTimeout, setInterval, URL, URLSearchParams, atob or AbortController
//   - a run is killed after about 3 s of wall time ("Wall timer exceeded")
// Date.now() does not advance during synchronous work.

// A pause between Bot API calls. On tgcloud there is no timer, so this returns
// immediately; flood waits are handled by stopping the run on HTTP 429.
export function sleep(ms) {
  if (!(ms > 0) || typeof setTimeout !== 'function') return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const canWait = () => typeof setTimeout === 'function';

// Leave a margin under the platform's ~3 s kill so the lock and last_tick
// report can still be written.
export const TICK_BUDGET_MS = 2200;
export const TICK_MAX_SENDS = 8;
export const TICK_NVD_PAGE = 100;
// One GitHub workflow run loops several isolate ticks. Cap sends so a 24 h
// lookback cannot empty into every chat in one burst.
export const WORKFLOW_MAX_SENDS = 160;
export const WORKFLOW_MAX_TICKS = 36;
export const WORKFLOW_BUDGET_MS = 8 * 60_000;
// NVD: 5 requests / 30 s without a key, 50 with one.
export const NVD_GAP_MS = 6500;
export const NVD_GAP_KEY_MS = 700;
export const WALL_TIMER_RETRIES = 3;
export const LOCK_WAIT_MS = 16_000;
