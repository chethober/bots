// What the CHTH hub can ask of this bot (see hub_command.js). Counts only: never ids, names,
// phone numbers or anything about a sign-in.

import { db } from 'sdk';
import { ADMIN_IDS } from './config.js';
import { idCall, idEnabled } from './id_client.js';
import { deliver } from './notify.js';
import { counterValues, userTotals } from './stats.js';
import { hubCommands } from '../schema.js';
import { makeClaim, standard } from './hub_admin_kit.js';

export const claim = makeClaim(db, hubCommands);

async function metrics() {
  const [counts, totals] = await Promise.all([counterValues(), userTotals()]);
  return { ...totals, ...counts, idConfigured: idEnabled() ? 1 : 0 };
}

export const handlers = standard({
  name: 'chththcbot',
  version: '1.0.0',
  metrics,
  async health() {
    const reachable = idEnabled() ? Number((await idCall('ping')).ok) : 0;
    return { idConfigured: idEnabled() ? 1 : 0, idReachable: reachable };
  },
  actions: [
    { cmd: 'idping', label: '🔗 Ping CHTH ID', readOnly: true },
    { cmd: 'notifytest', label: '🔔 Send myself a test notification', readOnly: true },
  ],
  extra: {
    async idping() {
      if (!idEnabled()) return { text: '⚠️ CHTH ID is not configured (id_secrets.js).', html: true };
      const r = await idCall('ping');
      return { text: r.ok ? '✅ CHTH ID answered.' : `⚠️ CHTH ID: <code>${String(r.error ?? 'error').replace(/[^a-z_]/g, '')}</code>`, html: true };
    },
    // Only ever to the admin who tapped it, so it can't be used to message anyone else.
    async notifytest(args) {
      const to = Number(args?.admin);
      if (!ADMIN_IDS.includes(to)) throw new Error('Not an admin.');
      const r = await deliver({ to, type: 'test', scope: 'security', data: {} });
      return { text: r.ok ? '🔔 Sent. Check the bot.' : `⚠️ Not sent: ${r.error}.`, html: true };
    },
  },
});
