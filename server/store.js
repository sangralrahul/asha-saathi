// A small JSON-file store. One file, rewritten atomically. If the folder is not
// writable (read-only container, odd permissions) the app keeps working in memory.
//
// Given a shared key-value store (server/kv.js), every copy of the server keeps the
// same record there instead: pull() before reading, push() after a change. Live
// events are kept in a short numbered log, so a copy that did not make a change can
// still send it to the dashboards connected to it, and a browser that reconnects can
// ask for what it missed.
import fs from 'node:fs';
import path from 'node:path';
import { buildSeed } from './seed.js';

const KEY = 'asha-saathi:db';
const SEQ_KEY = 'asha-saathi:seq';
const MAX_EVENTS = 100;
const MAX_RECORDS = 500;

export function createStore(dir, kv = null) {
  const file = path.join(dir, 'db.json');
  let writable = !kv;
  let timer = null;
  let dirty = false;

  // A new record keeps the event count going, so a listener never sees the count fall.
  const fresh = (prev) => ({ version: 1, createdAt: new Date().toISOString(), seed: buildSeed(), visits: [], alerts: [], seq: prev?.seq || 0, events: prev?.events || [] });
  const valid = (d) => d?.version === 1 && Array.isArray(d.visits) && Array.isArray(d.alerts);
  const normalise = (d) => Object.assign(d, { seq: Number(d.seq) || 0, events: Array.isArray(d.events) ? d.events : [] });

  function load() {
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (valid(d)) return normalise(d);
    } catch {
      /* first run or unreadable file: start fresh */
    }
    return null;
  }

  let db = (!kv && load()) || fresh();

  function flush() {
    timer = null;
    if (!writable) return;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
      fs.renameSync(tmp, file);
    } catch (err) {
      writable = false;
      console.warn(`[store] ${dir} is not writable (${err.code || err.message}); keeping data in memory only.`);
    }
  }
  const save = () => {
    dirty = true;
    if (!kv && !timer) timer = setTimeout(flush, 150);
  };
  save();

  const trim = (list, max) => {
    if (list.length > max) list.splice(0, list.length - max);
  };

  return {
    /** 'shared' (one record for every server copy), 'file' or 'memory'. */
    get mode() {
      return kv ? 'shared' : writable ? 'file' : 'memory';
    },
    get shared() {
      return Boolean(kv);
    },
    get seq() {
      return db.seq;
    },
    get seed() {
      return db.seed;
    },
    visits(limit = 200) {
      return db.visits.slice(-limit).reverse();
    },
    visit(id) {
      return db.visits.find((v) => v.id === id) || null;
    },
    /** Insert or return the existing record: phones retry after going offline, so ids repeat. */
    addVisit(v) {
      const existing = db.visits.find((x) => x.id === v.id);
      if (existing) return { visit: existing, created: false };
      db.visits.push(v);
      trim(db.visits, MAX_RECORDS);
      save();
      return { visit: v, created: true };
    },
    alerts(limit = 200) {
      return db.alerts.slice(-limit).reverse();
    },
    addAlert(a) {
      const existing = db.alerts.find((x) => x.id === a.id || x.visitId === a.visitId);
      if (existing) return { alert: existing, created: false };
      db.alerts.push(a);
      trim(db.alerts, MAX_RECORDS);
      save();
      return { alert: a, created: true };
    },
    ackAlert(id, by) {
      const a = db.alerts.find((x) => x.id === id);
      if (!a) return null;
      if (!a.ackAt) {
        a.ackAt = new Date().toISOString();
        a.ackBy = by;
        save();
      }
      return a;
    },
    reset() {
      db = fresh(db);
      save();
    },
    /** Adds a live event to the numbered log and returns its number. */
    logEvent(event, data) {
      db.seq += 1;
      db.events.push({ seq: db.seq, event, data });
      trim(db.events, MAX_EVENTS);
      save();
      return db.seq;
    },
    eventsAfter(seq) {
      return db.events.filter((e) => e.seq > seq);
    },
    /** Shared mode: read the record every copy shares. A new day starts a fresh demo village. */
    async pull() {
      if (!kv) return;
      try {
        const [raw] = await kv(['GET', KEY]);
        const d = raw ? JSON.parse(raw) : null;
        if (valid(d)) {
          db = normalise(d);
          dirty = false;
          if (new Date(db.createdAt).toDateString() !== new Date().toDateString()) {
            db = fresh(db);
            dirty = true;
          }
        } else {
          dirty = true; // nothing shared yet: this copy's fresh record becomes the shared one
        }
      } catch (err) {
        console.warn(`[store] could not read the shared store (${err.message}); answering from this copy's memory.`);
      }
    },
    /** Shared mode: pull only if another copy has logged a newer event. */
    async pullIfNewer() {
      if (!kv) return false;
      try {
        const [seq] = await kv(['GET', SEQ_KEY]);
        if (Number(seq) > db.seq) {
          await this.pull();
          return true;
        }
      } catch (err) {
        console.warn(`[store] could not check the shared store (${err.message}).`);
      }
      return false;
    },
    /** Shared mode: write this copy's change for every other copy to see. */
    async push() {
      if (!kv || !dirty) return;
      dirty = false;
      try {
        await kv(['SET', KEY, JSON.stringify(db)], ['SET', SEQ_KEY, String(db.seq)]);
      } catch (err) {
        dirty = true;
        console.warn(`[store] could not write to the shared store (${err.message}).`);
      }
    },
    flushNow: flush,
  };
}
