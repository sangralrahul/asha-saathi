// Records are saved on the phone first, then sent. With no internet they wait in a
// queue and go out, in order, as soon as the connection is back.
const KEYS = { queue: 'asha.queue.v1', visits: 'asha.visits.v1', sim: 'asha.simOffline' };

function read(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the in-page copy still works for this session */
  }
}

export const offline = {
  get simulated() {
    return read(KEYS.sim, false) === true;
  },
  set simulated(on) {
    write(KEYS.sim, Boolean(on));
  },
  isOnline() {
    return navigator.onLine && !this.simulated;
  },

  /** The phone's own copy of visits, newest first. */
  visits() {
    return read(KEYS.visits, []);
  },
  upsertVisit(v) {
    const all = this.visits().filter((x) => x.id !== v.id);
    all.unshift(v);
    write(KEYS.visits, all.slice(0, 300));
  },
  patchVisit(id, patch) {
    const all = this.visits().map((x) => (x.id === id ? { ...x, ...patch } : x));
    write(KEYS.visits, all);
  },
  clear() {
    write(KEYS.visits, []);
    write(KEYS.queue, []);
  },

  pending() {
    return read(KEYS.queue, []);
  },
  enqueue(item) {
    const q = this.pending().filter((x) => !(x.kind === item.kind && x.body.id === item.body.id));
    q.push(item);
    write(KEYS.queue, q);
  },

  async post(url, body) {
    if (!this.isOnline()) throw Object.assign(new Error('offline'), { offline: true });
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.status >= 500 || res.status === 0) throw Object.assign(new Error(data.message || 'server error'), { offline: true });
    return { ok: res.ok, status: res.status, data };
  },

  /** Send everything waiting, oldest first. Stops at the first network failure. */
  async flush(onSent = () => {}) {
    let sent = 0;
    for (const item of this.pending()) {
      try {
        const r = await this.post(item.kind === 'visit' ? '/api/visits' : '/api/alerts', item.body);
        write(KEYS.queue, this.pending().filter((x) => !(x.kind === item.kind && x.body.id === item.body.id)));
        sent++;
        onSent(item, r);
      } catch {
        break;
      }
    }
    return sent;
  },
};
