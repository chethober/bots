// In-memory tgcloud SDK for scheduler and delivery tests.
const stores = new Map();
const tableMeta = new WeakMap();

function col(name) {
  const c = {
    _col: name,
    primaryKey() { return c; },
    notNull() { return c; },
    default() { return c; },
    unique() { return c; },
  };
  return c;
}

export const integer = col;
export const text = col;
export const real = col;
export const boolean = col;
export const json = col;
export const index = () => ({ on() { return this; } });
export const uniqueIndex = index;

export function table(name, cols) {
  const t = { _name: name };
  const keys = {};
  for (const [k, c] of Object.entries(cols)) {
    t[k] = { key: k, name: c._col ?? k, table: name };
    keys[k] = t[k];
  }
  tableMeta.set(t, { name, keys });
  if (!stores.has(name)) stores.set(name, []);
  return t;
}

export const eq = (col, val) => ({ op: 'eq', col, val });
export const gt = (col, val) => ({ op: 'gt', col, val });
export const lt = (col, val) => ({ op: 'lt', col, val });
export const lte = (col, val) => ({ op: 'lte', col, val });
export const and = (...xs) => ({ op: 'and', xs: xs.filter(Boolean) });
export const or = (...xs) => ({ op: 'or', xs: xs.filter(Boolean) });
export const inArray = (col, vals) => ({ op: 'in', col, vals });
export const isNull = (col) => ({ op: 'null', col });
export const asc = (col) => ({ op: 'asc', col });
export const desc = (col) => ({ op: 'desc', col });

export const sql = Object.assign((strings, ...values) => ({ _sql: true, strings, values }), {
  raw: (s) => ({ _raw: s }),
});

function rowsOf(table) {
  return stores.get(table._name) ?? [];
}

function match(row, where) {
  if (!where) return true;
  if (where._sql) {
    const text = where.strings.join('?');
    if (text.includes('date_added') || text.includes('dateAdded')) {
      const since = where.values.find((v) => typeof v === 'string');
      return !since || String(row.dateAdded ?? '') >= since;
    }
    return true;
  }
  if (where.op === 'and') return where.xs.every((w) => match(row, w));
  if (where.op === 'or') return where.xs.some((w) => match(row, w));
  const key = where.col?.key;
  const v = row[key];
  if (where.op === 'eq') return v === where.val || (where.val === true && v === 1) || (where.val === false && v === 0);
  if (where.op === 'gt') return v > where.val;
  if (where.op === 'lt') return v < where.val;
  if (where.op === 'lte') return v <= where.val;
  if (where.op === 'in') return where.vals.includes(v);
  if (where.op === 'null') return v == null;
  return true;
}

function project(row, fields) {
  if (!fields) return { ...row };
  const out = {};
  for (const [k, col] of Object.entries(fields)) out[k] = row[col?.key ?? k];
  return out;
}

function sortRows(rows, order) {
  if (!order?.length) return rows;
  return [...rows].sort((a, b) => {
    for (const o of order) {
      const col = o.col ?? o;
      const dir = o.op === 'desc' ? -1 : 1;
      const key = col?.key;
      if (a[key] < b[key]) return -1 * dir;
      if (a[key] > b[key]) return 1 * dir;
    }
    return 0;
  });
}

function selectBuilder(fields) {
  const q = { fields, table: null, where: null, order: [], limit: null };
  const api = {
    from(table) { q.table = table; return api; },
    where(w) { q.where = w; return api; },
    orderBy(...o) { q.order = o; return api; },
    limit(n) { q.limit = n; return api; },
    async all() {
      let rows = rowsOf(q.table).filter((r) => match(r, q.where));
      rows = sortRows(rows, q.order);
      if (q.limit != null) rows = rows.slice(0, q.limit);
      return rows.map((r) => project(r, q.fields));
    },
    async get() {
      return (await api.all())[0];
    },
  };
  return api;
}

function insertBuilder(table) {
  let payload = [];
  let mode = null;
  let conflict = null;
  const api = {
    values(v) { payload = Array.isArray(v) ? v : [v]; return api; },
    onConflictDoNothing() { mode = 'nothing'; return api; },
    onConflictDoUpdate(spec) { mode = 'update'; conflict = spec; return api; },
    returning() { return api; },
    async run() {
      const rows = rowsOf(table);
      const added = [];
      for (const item of payload) {
        const row = { ...item };
        if (row.id == null && table.id) {
          row.id = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
        }
        const pk = table.cveId ? 'cveId' : table.key ? 'key' : 'id';
        const idx = rows.findIndex((r) => {
          if (table._name === 'alerts') return r.cveId === row.cveId && r.kind === row.kind;
          return r[pk] === row[pk];
        });
        if (idx >= 0) {
          if (mode === 'nothing') continue;
          if (mode === 'update') {
            rows[idx] = { ...rows[idx], ...row };
            added.push(rows[idx]);
            continue;
          }
        }
        rows.push(row);
        added.push(row);
      }
      stores.set(table._name, rows);
      return Object.assign(added, { rowsAffected: added.length });
    },
  };
  return api;
}

function updateBuilder(table) {
  let patch = {};
  let where = null;
  const api = {
    set(v) { patch = v; return api; },
    where(w) { where = w; return api; },
    async run() {
      const rows = rowsOf(table);
      let n = 0;
      for (const row of rows) {
        if (!match(row, where)) continue;
        Object.assign(row, patch);
        n++;
      }
      return { rowsAffected: n };
    },
  };
  return api;
}

function sqlText(query) {
  if (!query?._sql) return String(query ?? '');
  return query.strings.reduce((acc, s, i) => acc + s + (i < query.values.length ? String(query.values[i]) : ''), '');
}

export const db = {
  select(fields) { return selectBuilder(fields); },
  insert(table) { return insertBuilder(table); },
  update(table) { return updateBuilder(table); },
  delete(table) {
    return {
      where(w) {
        return {
          async run() {
            stores.set(table._name, rowsOf(table).filter((r) => !match(r, w)));
            return { rowsAffected: 1 };
          },
        };
      },
    };
  },
  async run(query) {
    const text = sqlText(query);
    const settings = stores.get('settings') ?? [];
    stores.set('settings', settings);
    if (/INSERT OR IGNORE INTO settings/i.test(text)) {
      if (!settings.some((r) => r.key === 'lock')) settings.push({ key: 'lock', value: '0' });
      return { rowsAffected: 1 };
    }
    const upd = /UPDATE settings SET value = (\S+)\s+WHERE key = 'lock' AND CAST\(value AS INTEGER\) < (-?\d+)/i.exec(text);
    if (upd) {
      const row = settings.find((r) => r.key === 'lock');
      const now = Number(upd[1]);
      const stale = Number(upd[2]);
      if (row && Number(row.value) < stale) {
        row.value = String(now);
        return { rowsAffected: 1 };
      }
      return { rowsAffected: 0 };
    }
    return { rowsAffected: 0 };
  },
  async all(query) {
    const text = sqlText(query);
    if (/FROM alerts a/i.test(text) && /status = 'seeded'/i.test(text)) return [];
    if (/FROM follows f/i.test(text)) {
      const follows = stores.get('follows') ?? [];
      const cves = stores.get('cves') ?? [];
      return follows.map((f) => {
        const cve = cves.find((c) => c.id === f.cveId);
        return { id: f.cveId, at: cve?.updatedAt ?? 0 };
      }).filter((r) => r.at < Math.floor(Date.now() / 1000) - 12 * 3600);
    }
    return [];
  },
  async get() { return undefined; },
};

export const sent = [];
export const apiCalls = [];
export let widgetError = null;
export let messageError = null;
export const messageErrors = new Map();

export function resetApi() {
  sent.length = 0;
  apiCalls.length = 0;
  widgetError = null;
  messageError = null;
  messageErrors.clear();
}

export function setWidgetError(err) { widgetError = err; }
export function setMessageError(err) { messageError = err; }
export function setChatMessageError(chatId, err) { messageErrors.set(chatId, err); }

export class BotApiError extends Error {
  constructor(description, { code = 400, parameters } = {}) {
    super(description);
    this.description = description;
    this.code = code;
    this.parameters = parameters;
  }
}
export class EndpointError extends Error {}

export const api = {
  async sendWidget(params) {
    apiCalls.push({ method: 'sendWidget', params });
    if (widgetError) throw widgetError;
    const msg = { message_id: sent.length + 1, chat: { id: params.chat_id }, widget: true };
    sent.push({ type: 'widget', ...params });
    return msg;
  },
  async sendMessage(params) {
    apiCalls.push({ method: 'sendMessage', params });
    const err = messageErrors.get(params.chat_id) ?? messageError;
    if (err) throw err;
    const msg = { message_id: sent.length + 1, chat: { id: params.chat_id }, text: params.text };
    sent.push({ type: 'text', ...params });
    return msg;
  },
};

export let fetchImpl = async () => ({
  ok: true,
  status: 200,
  async json() { return { vulnerabilities: [], totalResults: 0, items: [], data: [] }; },
  async text() { return ''; },
});
export function setFetch(fn) { fetchImpl = fn; }
export const fetch = (...args) => fetchImpl(...args);

export function resetStore() {
  stores.clear();
}

export function seed(table, rows) {
  stores.set(table, rows.map((r) => ({ ...r })));
}

export function dump(table) {
  return (stores.get(table) ?? []).map((r) => ({ ...r }));
}
