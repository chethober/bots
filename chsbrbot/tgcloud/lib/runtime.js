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
