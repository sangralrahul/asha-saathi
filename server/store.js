// A small JSON-file store. One file, rewritten atomically. If the folder is not
// writable (read-only container, odd permissions) the app keeps working in memory.
import fs from 'node:fs';
import path from 'node:path';
import { buildSeed } from './seed.js';

export function createStore(dir) {
  const file = path.join(dir, 'db.json');
  let writable = true;
  let timer = null;

  const fresh = () => ({ version: 1, createdAt: new Date().toISOString(), seed: buildSeed(), visits: [], alerts: [] });

  function load() {
    try {
      const db = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (db?.version === 1 && Array.isArray(db.visits)) return db;
    } catch {
      /* first run or unreadable file: start fresh */
    }
    return null;
  }

  let db = load() || fresh();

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
    if (!timer) timer = setTimeout(flush, 150);
  };
  save();

  return {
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
      db = fresh();
      save();
    },
    flushNow: flush,
  };
}
