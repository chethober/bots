// The optional pull path for notifications. By default CHTH ID sends them itself with the bot's
// token (so this bot is only needed for the buttons under them). If CHTH ID would rather queue
// jobs and let the bot send, endpoints/tick.js calls drain(): it claims a batch, sends each
// with notify.deliver() and reports what happened. With nothing queued (or CHTH ID not
// answering) it does nothing.

import { idCall, idEnabled } from './id_client.js';
import { deliver } from './notify.js';

export const BATCH = 20;

export async function drain(limit = BATCH) {
  if (!idEnabled()) return { claimed: 0, sent: 0, failed: 0 };
  const r = await idCall('outbox.claim', { limit });
  const jobs = r.ok && Array.isArray(r.jobs) ? r.jobs.slice(0, limit) : [];
  const results = [];
  for (const job of jobs) {
    const d = await deliver(job);
    results.push({ id: job?.id, ok: d.ok, ...(d.ok ? {} : { error: d.error }) });
  }
  if (results.length) await idCall('outbox.ack', { results });
  const sent = results.filter((x) => x.ok).length;
  return { claimed: jobs.length, sent, failed: jobs.length - sent };
}
