// Asha Saathi server: serves the phone app and the ANM dashboard, stores visits,
// re-checks every record with the same danger rules the phone used, and pushes
// alerts to the ANM live over Server-Sent Events. No npm dependencies.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

import { createStore } from './store.js';
import { kv, kvEnabled } from './kv.js';
import { env, sarvamTranscribe, sarvamSpeak, postWebhook } from './providers.js';
import { evaluate } from '../public/js/core/rules.js';
import { LIMITS, SYMPTOM_BY_CODE } from '../public/js/core/parse.js';
import { dueSoon, vaccineAnswer } from '../public/js/core/vaccines.js';
import { monthFromLmp } from './seed.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
// On Vercel: the village's dates follow India time (Vercel runs on UTC), the code folder is
// read-only so a copy without the shared store keeps data in /tmp, and several copies of
// the server may run at once, so the shared store (server/kv.js) is what keeps them in step.
const ON_VERCEL = Boolean(process.env.VERCEL);
if (ON_VERCEL) process.env.TZ = process.env.APP_TZ || 'Asia/Kolkata';
const store = createStore(process.env.DATA_DIR || (ON_VERCEL ? '/tmp/asha-saathi' : path.join(ROOT, 'data')), kvEnabled ? kv : null);
// A serverless function can't hold a stream forever: close it before the limit and let the browser reconnect.
const SSE_MAX_MS = Number(process.env.SSE_MAX_SECONDS || (ON_VERCEL ? 50 : 0)) * 1000;

// With the shared store, one request at a time per copy, so two requests never overwrite each other's change.
let queue = Promise.resolve();
function exclusive(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

// ---------- Server-Sent Events: the ANM dashboard and phones listen here ----------
// Every event is numbered. A browser that reconnects sends the last number it saw
// (Last-Event-ID) and gets what it missed; with the shared store, each copy also
// checks every 1.5 s for events another copy logged and passes them on.
const listeners = new Set(); // { res, seq }
const sse = (e) => `id: ${e.seq}\nevent: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`;
function sendNewEvents(conn) {
  for (const e of store.eventsAfter(conn.seq)) {
    conn.res.write(sse(e));
    conn.seq = e.seq;
  }
}
function broadcast(event, data) {
  store.logEvent(event, data);
  for (const conn of listeners) sendNewEvents(conn);
}
setInterval(() => {
  for (const conn of listeners) conn.res.write(': ping\n\n');
}, 25000).unref();
let watcher = null;
function watchSharedEvents() {
  if (watcher || !store.shared) return;
  watcher = setInterval(() => {
    if (!listeners.size) {
      clearInterval(watcher);
      watcher = null;
      return;
    }
    exclusive(async () => {
      if (await store.pullIfNewer()) for (const conn of listeners) sendNewEvents(conn);
    }).catch((err) => console.warn('[events]', err.message));
  }, 1500);
}

// ---------- helpers ----------
function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'content-type': isJson ? MIME['.json'] : headers['content-type'] || 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req, 256 * 1024);
  try {
    return JSON.parse(buf.toString('utf8') || '{}');
  } catch {
    throw Object.assign(new Error('Body must be JSON'), { status: 400 });
  }
}

const str = (v, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v, [lo, hi]) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

/** Never trust the phone: rebuild the record from validated fields and re-run the rules. */
function cleanVisit(body) {
  const seed = store.seed;
  const woman = seed.women.find((w) => w.id === body.beneficiaryId) || null;
  const sys = num(body.bp?.sys, LIMITS.sys);
  const dia = num(body.bp?.dia, LIMITS.dia);
  const visit = {
    id: str(body.id, 64) || crypto.randomUUID(),
    createdAt: str(body.createdAt, 40) || new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    asha: seed.asha.id,
    beneficiaryId: woman?.id || null,
    name: { text: str(body.name?.text, 80) || woman?.name.hi || '', en: str(body.name?.en, 80) || woman?.name.en || '', source: woman ? 'line_list' : 'spoken' },
    month: num(body.month, LIMITS.month),
    bp: sys && dia && sys > dia ? { sys, dia } : null,
    hb: num(body.hb, LIMITS.hb),
    weight: num(body.weight, LIMITS.weight),
    symptoms: Array.isArray(body.symptoms) ? [...new Set(body.symptoms.filter((s) => SYMPTOM_BY_CODE[s]))] : [],
    transcripts: Array.isArray(body.transcripts) ? body.transcripts.slice(0, 8).map((t) => str(t, 400)) : [],
    lang: body.lang === 'en' ? 'en' : 'hi',
    savedOffline: Boolean(body.savedOffline),
  };
  if (!visit.name.text) throw Object.assign(new Error('Visit needs a name'), { status: 400 });
  visit.risk = evaluate({ bp: visit.bp, hb: visit.hb === null ? null : { value: visit.hb }, symptoms: visit.symptoms });
  return visit;
}

function buildAlert(visit, body) {
  const { asha, anm } = store.seed;
  return {
    id: str(body.id, 64) || crypto.randomUUID(),
    visitId: visit.id,
    createdAt: str(body.createdAt, 40) || new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    level: visit.risk.level,
    title: {
      hi: `${visit.name.text}${visit.month ? `, ${visit.month}वां महीना` : ''} — ${visit.risk.level === 'urgent' ? 'तुरंत रेफ़र' : 'आज PHC भेजें'}`,
      en: `${visit.name.en || visit.name.text}${visit.month ? `, month ${visit.month}` : ''} — ${visit.risk.level === 'urgent' ? 'refer now' : 'send to PHC today'}`,
    },
    reasons: visit.risk.reasons,
    advice: visit.risk.advice,
    asha: asha.name,
    ashaPhone: asha.phone,
    anm: anm.name,
    visitAt: visit.createdAt,
    ackAt: null,
  };
}

// ---------- API ----------
const routes = {
  'GET /api/health': () => ({ ok: true, uptime: Math.round(process.uptime()), store: store.mode }),

  'GET /api/config': () => ({
    asha: store.seed.asha,
    anm: store.seed.anm,
    place: store.seed.place,
    voice: { sarvam: Boolean(env.sarvamKey), sttModel: env.sttModel, ttsModel: env.ttsModel },
    alerts: { webhook: Boolean(env.webhook) },
  }),

  'GET /api/line-list': () => {
    const today = new Date();
    return {
      women: store.seed.women.map((w) => ({ ...w, month: monthFromLmp(w.lmp, today) })),
      children: store.seed.children,
    };
  },

  'GET /api/visits': () => ({ visits: store.visits() }),

  'POST /api/visits': async (req) => {
    const body = await readJson(req);
    const { visit, created } = store.addVisit(cleanVisit(body));
    if (created) broadcast('visit', visit);
    return { visit, created };
  },

  'GET /api/alerts': () => ({ alerts: store.alerts() }),

  'POST /api/alerts': async (req) => {
    const body = await readJson(req);
    let visit = store.visit(str(body.visitId, 64));
    if (!visit && body.visit) visit = store.addVisit(cleanVisit(body.visit)).visit; // phone was offline for both
    if (!visit) throw Object.assign(new Error('Unknown visit'), { status: 404 });
    if (visit.risk.level === 'normal') throw Object.assign(new Error('This visit has no danger sign'), { status: 422 });
    const { alert, created } = store.addAlert(buildAlert(visit, body));
    if (created) {
      broadcast('alert', alert);
      postWebhook(alert).then((r) => r.sent || !env.webhook || console.warn('[webhook]', r));
    }
    return { alert, created };
  },

  'GET /api/vaccines/due': () => {
    const list = dueSoon(store.seed.children, new Date(), 7);
    return { list, answer: vaccineAnswer(list) };
  },

  'POST /api/demo/reset': () => {
    store.reset();
    broadcast('reset', {});
    return { ok: true };
  },

  'POST /api/stt': async (req) => {
    if (!env.sarvamKey) return [503, { error: 'key_not_set', message: 'SARVAM_API_KEY not set. The phone falls back to the browser speech engine.' }];
    const audio = await readBody(req, 5 * 1024 * 1024);
    if (!audio.length) throw Object.assign(new Error('No audio'), { status: 400 });
    const names = store.seed.women.flatMap((w) => [w.name.hi, w.name.en]);
    const result = await sarvamTranscribe(audio, String(req.headers['content-type'] || 'audio/webm'), [...names, 'BP', 'बीपी', 'PHC', 'ANM', 'Hb', 'एचबी']);
    return result;
  },

  'POST /api/tts': async (req) => {
    if (!env.sarvamKey) return [503, { error: 'key_not_set', message: 'SARVAM_API_KEY not set. The phone uses the browser voice.' }];
    const body = await readJson(req);
    const text = str(body.text, 2500);
    if (!text) throw Object.assign(new Error('No text'), { status: 400 });
    return sarvamSpeak(text, body.lang === 'en' ? 'en-IN' : 'hi-IN');
  },
};

// Routes that never read or change visits and alerts skip the shared store (speech can take seconds).
const NO_STORE = new Set(['/api/health', '/api/stt', '/api/tts']);

function matchRoute(method, pathname) {
  const exact = routes[`${method} ${pathname}`];
  if (exact) return { handler: exact, params: {} };
  const ack = pathname.match(/^\/api\/alerts\/([\w-]{1,64})\/ack$/);
  if (method === 'POST' && ack) {
    return {
      handler: async (req) => {
        const body = await readJson(req).catch(() => ({}));
        const alert = store.ackAlert(ack[1], str(body.by, 40) || 'ANM');
        if (!alert) throw Object.assign(new Error('Unknown alert'), { status: 404 });
        broadcast('ack', alert);
        return { alert };
      },
      params: {},
    };
  }
  return null;
}

// ---------- static files ----------
const PAGES = { '/': 'index.html', '/anm': 'anm.html', '/demo': 'demo.html' };

async function serveStatic(req, res, pathname) {
  let rel = PAGES[pathname] || decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Forbidden');
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    const ext = path.extname(file).toLowerCase();
    const data = await readFile(file);
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': ext === '.woff2' ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      'permissions-policy': 'microphone=(self)',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    send(res, 404, 'Not found');
  }
}

// The whole app is this one handler: `node server/server.js` serves it on a port,
// and on Vercel api/index.js hands every request to it.
export async function handler(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    if (pathname === '/api/events' && req.method === 'GET') {
      if (store.shared) await exclusive(() => store.pull());
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      res.write(`retry: 1500\nevent: hello\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`);
      // Resume after the last event the browser saw, unless the count went backwards (a fresh server).
      const last = Number(req.headers['last-event-id']);
      const conn = { res, seq: Number.isInteger(last) && last >= 0 && last <= store.seq ? last : store.seq };
      listeners.add(conn);
      sendNewEvents(conn);
      watchSharedEvents();
      const timer = SSE_MAX_MS ? setTimeout(() => res.end(), SSE_MAX_MS) : null;
      req.on('close', () => {
        listeners.delete(conn);
        if (timer) clearTimeout(timer);
      });
      return;
    }
    if (pathname.startsWith('/api/')) {
      const route = matchRoute(req.method, pathname);
      if (!route) return send(res, 404, { error: 'not_found' });
      const usesStore = store.shared && !NO_STORE.has(pathname);
      const out = usesStore
        ? await exclusive(async () => {
            await store.pull();
            try {
              return await route.handler(req);
            } finally {
              await store.push();
            }
          })
        : await route.handler(req);
      if (Array.isArray(out)) return send(res, out[0], out[1]);
      return send(res, 200, out);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, pathname);
  } catch (err) {
    const status = err.status || (err.code === 'key_not_set' ? 503 : 502);
    if (status >= 500) console.error(`[${req.method} ${pathname}]`, err.message);
    if (!res.headersSent) send(res, status, { error: err.code || 'error', message: err.message });
  }
}

// Listen only when started directly (Docker, npm start), not when Vercel imports the handler.
const startedDirectly = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (startedDirectly) {
  const server = http.createServer(handler);
  server.listen(PORT, HOST, () => {
    console.log(`Asha Saathi is running on http://localhost:${PORT}`);
    console.log(`  ASHA phone app:  http://localhost:${PORT}/`);
    console.log(`  ANM dashboard:   http://localhost:${PORT}/anm`);
    console.log(`  Side-by-side:    http://localhost:${PORT}/demo`);
    console.log(`  Voice: ${env.sarvamKey ? `Sarvam ${env.sttModel} + ${env.ttsModel}` : 'browser speech (no key needed)'}; alert webhook: ${env.webhook ? 'on' : 'off'}`);
  });
  const shutdown = () => {
    store.flushNow();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
