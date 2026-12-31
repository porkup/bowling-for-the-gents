// Saving and live updates.
// Every score has its own address (night / game / person), so the order things are typed in
// can't matter and two people can work on the same night at once.
import { DB_URL, ROOT } from "./config.js";

const QUEUE = "gents-unsaved";
const setAt = (tree, path, value) => {
  const keys = path.split("/").filter(Boolean);
  if (!keys.length) return value || {};
  let o = tree;
  keys.slice(0, -1).forEach(k => { if (typeof o[k] !== "object" || o[k] === null) o[k] = {}; o = o[k]; });
  if (value == null) delete o[keys.at(-1)]; else o[keys.at(-1)] = value;
  return tree;
};

export class Store {
  constructor() {
    this.server = null;               // what the database last told us
    this.pending = new Map();         // typed here, not confirmed saved yet
    this.status = "loading";          // loading | live | offline | refused
    this.listeners = new Set();
    try {
      const q = JSON.parse(localStorage.getItem(QUEUE) || "{}");
      if (Date.now() - (q.at || 0) < 12 * 3600e3) Object.entries(q.writes || {}).forEach(([k, v]) => this.pending.set(k, v));
    } catch { }
  }
  onChange(f) { this.listeners.add(f); }
  changed() { this.cache = null; this.listeners.forEach(f => f()); }
  setStatus(s) { if (s !== this.status) { this.status = s; this.changed(); } }

  // What to show: the database plus anything typed here that hasn't landed yet.
  get tree() {
    if (!this.server) return null;
    if (!this.cache) {
      this.cache = structuredClone(this.server);
      for (const [k, v] of this.pending) setAt(this.cache, k, v);
    }
    return this.cache;
  }
  get unsaved() { return this.pending.size; }

  write(changes) {
    for (const [k, v] of Object.entries(changes)) { this.pending.delete(k); this.pending.set(k, v ?? null); }
    this.keep(); this.changed(); this.flush();
  }
  keep() {
    try {
      if (this.pending.size) localStorage.setItem(QUEUE, JSON.stringify({ at: Date.now(), writes: Object.fromEntries(this.pending) }));
      else localStorage.removeItem(QUEUE);
    } catch { }
  }
  async flush() {
    if (this.busy || !this.pending.size || !this.server) return;
    this.busy = true; clearTimeout(this.retry);
    // One request can't hold both a night and something inside it, so stop before a clash.
    const batch = new Map(), clash = k => [...batch.keys()].some(b => k.startsWith(b + "/") || b.startsWith(k + "/"));
    for (const [k, v] of this.pending) { if (clash(k)) break; batch.set(k, v); }
    try {
      await this.send(Object.fromEntries(batch));
      for (const [k, v] of batch) {
        this.server = setAt(this.server, k, v);
        if (this.pending.get(k) === v) this.pending.delete(k);
      }
      this.tries = 0; this.busy = false; this.keep();
      if (this.status !== "live") this.status = "live";
      this.changed(); this.flush();
    } catch (e) {
      this.busy = false;
      this.tries = (this.tries || 0) + 1;
      this.setStatus(e.refused ? "refused" : "offline"); this.changed();
      this.retry = setTimeout(() => this.flush(), Math.min(15000, 1500 * this.tries));
    }
  }
  // Waits a few seconds for saves to land. Resolves to how many are still not saved.
  async settle(ms = 5000) {
    const end = Date.now() + ms;
    this.flush();
    while (this.pending.size && Date.now() < end) await new Promise(r => setTimeout(r, 80));
    return this.pending.size;
  }
}

// ── The group's database (Firebase, over plain web requests) ────────────
export class FirebaseStore extends Store {
  url(path = "") { return `${DB_URL}/${ROOT}${path && "/" + path}.json`; }
  start() {
    const open = () => {
      this.stream?.close();
      const es = this.stream = new EventSource(this.url());
      const apply = (e, merge) => {
        const m = JSON.parse(e.data); if (!m) return;
        if (merge) for (const [k, v] of Object.entries(m.data || {})) this.server = setAt(this.server || {}, `${m.path}/${k}`, v);
        else this.server = setAt(this.server || {}, m.path, m.data);
        this.status = "live"; this.changed(); this.flush();
      };
      es.addEventListener("put", e => apply(e));
      es.addEventListener("patch", e => apply(e, true));
      es.addEventListener("cancel", () => this.setStatus("refused"));
      es.onerror = () => {
        if (!this.server) fetch(this.url("players")).then(r => this.setStatus(r.status === 401 || r.status === 403 ? "refused" : "offline"), () => this.setStatus("offline"));
        else this.setStatus("offline");
        if (es.readyState === 2) { clearTimeout(this.again); this.again = setTimeout(open, 4000); }
      };
    };
    open();
    addEventListener("online", () => { open(); this.flush(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && this.status !== "live") { open(); this.flush(); } });
  }
  async send(changes) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 10000);
    try {
      const r = await fetch(this.url(), { method: "PATCH", body: JSON.stringify(changes), signal: stop.signal });
      if (!r.ok) throw Object.assign(new Error(`Save failed (${r.status})`), { refused: r.status === 401 || r.status === 403 });
    } finally { clearTimeout(t); }
  }
}

// ── The preview on claude.ai, which keeps its own separate copy ─────────
export class PreviewStore extends Store {
  constructor(db) { super(); this.db = db; }
  start() {
    this.docs = {};
    const late = setTimeout(() => this.setStatus("offline"), 10000);
    this.db.collection("years").onSnapshot(snap => {
      this.docs = Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
      if (snap.metadata.fromCache && !snap.docs.length) return;
      clearTimeout(late);
      const tree = { players: {}, nights: {} };
      for (const d of Object.values(this.docs)) for (const part of ["players", "nights"])
        for (const [k, v] of Object.entries(d[part] || {})) if (v != null) tree[part][k] = structuredClone(v);
      this.server = tree; this.status = "live"; this.changed(); this.flush();
    }, () => { clearTimeout(late); this.setStatus("offline"); });
  }
  async send(changes) {
    const byDoc = {};
    for (const [path, v] of Object.entries(changes)) {
      const id = path.startsWith("nights/") ? path.slice(7, 11) : "players";
      const o = byDoc[id] ||= {}, keys = path.split("/");
      setDeep(o, keys, v);
    }
    for (const [id, body] of Object.entries(byDoc)) {
      const ref = this.db.doc(`years/${id}`);
      if (this.docs[id]) await ref.update(body); else { await ref.set(body); this.docs[id] = body; }
    }
  }
}
const setDeep = (o, keys, v) => { keys.slice(0, -1).forEach(k => o = o[k] ||= {}); o[keys.at(-1)] = v; };
