// handlers/callback_query.js — every inline button (see lib/callbacks.js for the prefixes).

import onCallback from '../lib/callbacks.js';

export default async function (q) {
  return onCallback(q);
}
