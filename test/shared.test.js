// Two copies of the server, as Vercel runs them, sharing one store through a stand-in
// for Upstash's REST API. A visit and an alert sent to one copy must reach a dashboard
// that is listening on the other.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';

const TOKEN = 'test-token';
const data = new Map();
const copies = [];
let kvServer;
let A;
let B;

function startCopy(port, kvUrl) {
  const env = { ...process.env, PORT: String(port), KV_REST_API_URL: kvUrl, KV_REST_API_TOKEN: TOKEN, DATA_DIR: '/nonexistent-dir' };
  delete env.SARVAM_API_KEY;
  delete env.ALERT_WEBHOOK_URL;
  const child = spawn(process.execPath, ['server/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  copies.push(child);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 8000);
    child.stdout.on('data', (d) => String(d).includes('running') && (clearTimeout(timer), resolve(`http://127.0.0.1:${port}`)));
    child.on('exit', (code) => reject(new Error(`server exited ${code}`)));
  });
}

before(async () => {
  kvServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.headers.authorization !== `Bearer ${TOKEN}` || req.url !== '/pipeline') {
        res.writeHead(401).end();
        return;
      }
      const out = JSON.parse(body).map(([op, key, value]) => {
        if (op === 'GET') return { result: data.has(key) ? data.get(key) : null };
        if (op === 'SET') return data.set(key, value), { result: 'OK' };
        return { error: `unknown command ${op}` };
      });
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    });
  });
  await new Promise((r) => kvServer.listen(0, '127.0.0.1', r));
  const kvUrl = `http://127.0.0.1:${kvServer.address().port}`;
  const port = 30000 + Math.floor(Math.random() * 20000);
  [A, B] = await Promise.all([startCopy(port, kvUrl), startCopy(port + 1, kvUrl)]);
});

after(async () => {
  for (const child of copies) {
    if (child.exitCode === null) {
      const exited = new Promise((r) => child.once('exit', r));
      child.kill();
      await exited;
    }
  }
  kvServer?.close();
});

const post = (base, url, body) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
const getJson = (url) => fetch(url).then((r) => r.json());

/** Opens the live-events stream and lets a test wait for text in it. */
async function listen(base, headers = {}) {
  const ctrl = new AbortController();
  const res = await fetch(`${base}/api/events`, { signal: ctrl.signal, headers });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const s = { text: '', close: () => ctrl.abort() };
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        s.text += decoder.decode(value, { stream: true });
      }
    } catch {
      /* closed by the test */
    }
  })();
  s.waitFor = async (needle, ms = 6000) => {
    const end = Date.now() + ms;
    while (!s.text.includes(needle)) {
      if (Date.now() > end) throw new Error(`no "${needle}" in: ${s.text}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  return s;
}

test('both copies use the shared store', async () => {
  assert.equal((await getJson(`${A}/api/health`)).store, 'shared');
  assert.equal((await getJson(`${B}/api/health`)).store, 'shared');
});

test('a visit and alert sent to one copy reach a dashboard on the other', async () => {
  const dash = await listen(B);
  await dash.waitFor('event: hello');

  const visit = { id: 'shared-1', name: { text: 'सुनीता देवी' }, beneficiaryId: 'w1', month: 7, bp: { sys: 150, dia: 100 }, symptoms: ['swelling_feet'] };
  assert.equal((await post(A, '/api/visits', visit)).visit.risk.level, 'refer');
  assert.equal((await post(A, '/api/alerts', { visitId: 'shared-1' })).alert.visitId, 'shared-1');

  await dash.waitFor('event: alert');
  assert.match(dash.text, /id: \d+\nevent: visit/);
  dash.close();

  // Copy B's lists agree with copy A's, and marking it seen on B shows on A.
  const alerts = await getJson(`${B}/api/alerts`);
  assert.equal(alerts.alerts[0].visitId, 'shared-1');
  assert.equal((await getJson(`${B}/api/visits`)).visits[0].id, 'shared-1');
  assert.ok((await post(B, `/api/alerts/${alerts.alerts[0].id}/ack`, { by: 'ANM' })).alert.ackAt);
  assert.ok((await getJson(`${A}/api/alerts`)).alerts[0].ackAt);
});

test('a dashboard that reconnects is sent what it missed', async () => {
  const dash = await listen(A, { 'last-event-id': '0' });
  await dash.waitFor('event: ack');
  assert.ok(dash.text.indexOf('event: visit') < dash.text.indexOf('event: alert'));
  dash.close();
});
