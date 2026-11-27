// Boots the real server with no API keys and no .env, the way an evaluator would.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 30000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'asha-'));
let server;

before(async () => {
  const env = { ...process.env, PORT: String(PORT), DATA_DIR: dataDir };
  delete env.SARVAM_API_KEY;
  delete env.ALERT_WEBHOOK_URL;
  server = spawn(process.execPath, ['server/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 8000);
    server.stdout.on('data', (d) => String(d).includes('running') && (clearTimeout(timer), resolve()));
    server.on('exit', (code) => reject(new Error(`server exited ${code}`)));
  });
});

after(async () => {
  // Wait for the server to finish its last save before removing its data folder.
  if (server && server.exitCode === null) {
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await exited;
  }
  rmSync(dataDir, { recursive: true, force: true });
});

const post = (url, body) => fetch(BASE + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('main screen is the app, not a default page', async () => {
  const res = await fetch(`${BASE}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Asha Saathi/);
  assert.equal((await fetch(`${BASE}/anm`)).status, 200);
});

test('no keys: config says so, and speech endpoints answer "key not set"', async () => {
  const cfg = await (await fetch(`${BASE}/api/config`)).json();
  assert.equal(cfg.voice.sarvam, false);
  const stt = await fetch(`${BASE}/api/stt`, { method: 'POST', body: 'x', headers: { 'content-type': 'audio/webm' } });
  assert.equal(stt.status, 503);
  assert.equal((await stt.json()).error, 'key_not_set');
});

test('the server re-checks danger signs itself and drops unknown symptoms', async () => {
  const res = await post('/api/visits', { id: 's1', name: { text: 'सुनीता देवी' }, beneficiaryId: 'w1', month: 7, bp: { sys: 150, dia: 100 }, symptoms: ['swelling_feet', 'made_up'], risk: { level: 'normal' } });
  const { visit, created } = await res.json();
  assert.equal(created, true);
  assert.equal(visit.risk.level, 'refer');
  assert.deepEqual(visit.symptoms, ['swelling_feet']);
  const again = await (await post('/api/visits', { id: 's1', name: { text: 'x' } })).json();
  assert.equal(again.created, false); // a phone retrying after being offline does not duplicate
});

test('impossible readings are not stored', async () => {
  const { visit } = await (await post('/api/visits', { id: 's2', name: { text: 'टेस्ट' }, bp: { sys: 15, dia: 100 }, hb: 60 })).json();
  assert.equal(visit.bp, null);
  assert.equal(visit.hb, null);
});

test('alert reaches the ANM live, and her "seen" goes back', async () => {
  const events = [];
  const controller = new AbortController();
  const stream = fetch(`${BASE}/api/events`, { signal: controller.signal }).then(async (res) => {
    const reader = res.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      events.push(new TextDecoder().decode(value));
    }
  }).catch(() => {});
  await new Promise((r) => setTimeout(r, 200));

  const { alert } = await (await post('/api/alerts', { visitId: 's1' })).json();
  assert.equal(alert.level, 'refer');
  const { alert: seen } = await (await post(`/api/alerts/${alert.id}/ack`, { by: 'ANM' })).json();
  assert.ok(seen.ackAt);
  await new Promise((r) => setTimeout(r, 200));
  controller.abort();
  await stream;
  const all = events.join('');
  assert.match(all, /event: alert/);
  assert.match(all, /event: ack/);
});

test('an alert for a visit with no danger sign is refused', async () => {
  await post('/api/visits', { id: 's3', name: { text: 'पूजा कुमारी' }, bp: { sys: 110, dia: 70 } });
  assert.equal((await post('/api/alerts', { visitId: 's3' })).status, 422);
});

test('offline phone can send the visit inside the alert', async () => {
  const res = await post('/api/alerts', { visitId: 's4', visit: { id: 's4', name: { text: 'रेखा देवी' }, bp: { sys: 160, dia: 110 } } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).alert.level, 'urgent');
});

test('static files cannot escape the public folder', async () => {
  const res = await fetch(`${BASE}/%2e%2e/server/server.js`);
  assert.notEqual(res.status, 200);
});
