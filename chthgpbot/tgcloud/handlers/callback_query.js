// handlers/callback_query.js — every inline button (see lib/callbacks.js for the prefixes).

import { runDue } from '../lib/tick.js';
import onCallback from '../lib/callbacks.js';

export default async function (q) {
  await runDue().catch((e) => console.warn('due work failed', e.message));
  return onCallback(q);
}
