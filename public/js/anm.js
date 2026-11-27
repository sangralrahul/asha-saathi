// ANM dashboard: alerts arrive live from ASHA phones (Server-Sent Events).
// One click marks an alert as seen, and the ASHA's phone shows that it was seen.
import { SYMPTOM_BY_CODE } from './core/parse.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = { cfg: null, alerts: [], visits: [], fresh: new Set(), sound: false };

const time = (iso) => new Date(iso).toLocaleTimeString('hi-IN', { hour: 'numeric', minute: '2-digit' });
const isToday = (iso) => new Date(iso).toDateString() === new Date().toDateString();

function secondsBetween(a, b) {
  return Math.max(0, Math.round((new Date(b) - new Date(a)) / 1000));
}
function duration(s) {
  if (s < 90) return { hi: `${s} सेकंड`, en: `${s} s` };
  const m = Math.round(s / 60);
  return { hi: `${m} मिनट`, en: `${m} min` };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function renderSummary() {
  const today = state.visits.filter((v) => isToday(v.createdAt));
  const open = state.alerts.filter((a) => !a.ackAt).length;
  const red = new Set(today.filter((v) => v.risk?.sticker === 'red').map((v) => v.beneficiaryId || v.name.text)).size;
  const last = state.alerts[0];
  const lat = last ? duration(secondsBetween(last.visitAt, last.receivedAt)) : null;
  $('#summary').innerHTML =
    `आज <b>${today.length}</b> विज़िट, <b>${open}</b> खुले अलर्ट, <b>${red}</b> लाल स्टिकर।` +
    `<span class="lat">${lat ? `पिछला अलर्ट: ASHA के बोलने से यहाँ तक <b>${lat.hi}</b> (target: within 1 hour). ` : ''}Today: ${plural(today.length, 'visit')}, ${plural(open, 'open alert')}, ${red} high-risk.</span>`;
  document.title = `${open ? `(${open}) ` : ''}ANM डैशबोर्ड — Asha Saathi`;
}

function renderAlerts() {
  const box = $('#alertList');
  if (!state.alerts.length) {
    box.innerHTML = '<p class="empty">अभी कोई अलर्ट नहीं। जब ASHA खतरे का संकेत भेजेगी, वह यहाँ तुरंत दिखेगा।<br><small>No alerts yet. They appear here the moment an ASHA sends one.</small></p>';
    return;
  }
  const phone = (state.cfg?.asha?.phone || '').replace(/\s/g, '');
  box.innerHTML = state.alerts
    .map((a) => {
      const cls = ['alert', a.level === 'urgent' ? 'is-urgent' : '', a.ackAt ? 'is-seen' : '', state.fresh.has(a.id) ? 'is-new' : ''].join(' ');
      const action = a.ackAt
        ? `<span class="seen">✓ देख लिया, ${time(a.ackAt)} बजे</span>`
        : `<button class="btn" data-ack="${esc(a.id)}">देख लिया <small>Mark seen</small></button>`;
      return `<article class="${cls}">
        <h3>${esc(a.title.hi)}</h3>
        <ul>${a.reasons.map((r) => `<li>${esc(r.hi)} <span class="en">${esc(r.en)}</span></li>`).join('')}</ul>
        <p class="advice">${esc(a.advice.hi)}</p>
        <p class="from">ASHA ${esc(a.asha.hi)} ने ${time(a.visitAt)} बजे बोला, अलर्ट ${duration(secondsBetween(a.visitAt, a.receivedAt)).hi} में पहुँचा।</p>
        <div class="row">${action}${phone ? `<a class="btn is-quiet" href="tel:${esc(phone)}">${esc(a.asha.hi)} को कॉल करें</a>` : ''}</div>
      </article>`;
    })
    .join('');
}

function renderVisits() {
  const rows = state.visits.filter((v) => isToday(v.createdAt));
  const body = $('#visitRows');
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="6" class="empty">आज अभी कोई विज़िट दर्ज नहीं हुआ। <span class="en">No visits recorded today yet.</span></td></tr>';
  } else {
    body.innerHTML = rows
      .map((v) => {
        const high = v.bp && (v.bp.sys >= 140 || v.bp.dia >= 90);
        const sym = v.symptoms.map((c) => SYMPTOM_BY_CODE[c]?.hi || c).join(', ') || '—';
        const said = v.transcripts?.[0] ? `<span class="said">“${esc(v.transcripts[0])}”</span>` : '';
        return `<tr class="${state.fresh.has(v.id) ? 'is-new' : ''}">
          <td>${time(v.createdAt)}${v.savedOffline ? '<span class="en">offline, synced later</span>' : ''}</td>
          <td>${esc(v.name.text)}${v.name.en ? `<span class="en">${esc(v.name.en)}</span>` : ''}${said}</td>
          <td>${v.month ?? '—'}</td>
          <td class="bp ${high ? 'is-high' : ''}">${v.bp ? `${v.bp.sys}/${v.bp.dia}` : '—'}</td>
          <td>${esc(sym)}</td>
          <td><span class="dot is-${v.risk?.sticker || 'green'}" title="${v.risk?.sticker === 'red' ? 'High risk' : 'No danger sign'}"></span></td>
        </tr>`;
      })
      .join('');
  }
  // latest record per woman with a red sticker
  const seen = new Set();
  const hrp = state.visits.filter((v) => {
    const key = v.beneficiaryId || v.name.text;
    if (seen.has(key)) return false;
    seen.add(key);
    return v.risk?.sticker === 'red';
  });
  $('#hrpList').innerHTML = hrp.length
    ? hrp.map((v) => `<li><span class="dot is-red"></span><span>${esc(v.name.text)}${v.month ? `, ${v.month}वां महीना` : ''}</span><span class="why">${esc(v.risk.reasons.map((r) => r.hi).join('; '))}</span></li>`).join('')
    : '<li class="empty">कोई हाई-रिस्क गर्भवती नहीं। <span class="en">No high-risk pregnancies flagged.</span></li>';
}

function render() {
  renderSummary();
  renderAlerts();
  renderVisits();
}

function flash(id) {
  state.fresh.add(id);
  setTimeout(() => state.fresh.delete(id), 1500);
}

let audioCtx = null;
function chime() {
  if (!state.sound) return;
  audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
  const now = audioCtx.currentTime;
  [880, 660, 880].forEach((f, i) => {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, now + i * 0.18);
    g.gain.exponentialRampToValueAtTime(0.25, now + i * 0.18 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.16);
    o.connect(g).connect(audioCtx.destination);
    o.start(now + i * 0.18);
    o.stop(now + i * 0.18 + 0.17);
  });
}

async function load() {
  const [cfg, alerts, visits] = await Promise.all(['/api/config', '/api/alerts', '/api/visits'].map((u) => fetch(u).then((r) => r.json())));
  state.cfg = cfg;
  state.alerts = alerts.alerts;
  state.visits = visits.visits;
  $('#who').textContent = `${cfg.anm.name.hi}, ${cfg.place.subCentre.hi} — ${cfg.anm.name.en}, ${cfg.place.subCentre.en}`;
  render();
}

function connect() {
  const es = new EventSource('/api/events');
  const live = $('#live');
  let joined = false;
  es.addEventListener('hello', () => {
    live.classList.add('is-on');
    // After a dropped connection, fetch everything again so no alert is missed in the gap.
    if (joined) load();
    joined = true;
  });
  es.onerror = () => live.classList.remove('is-on');
  es.addEventListener('visit', (e) => {
    const v = JSON.parse(e.data);
    state.visits = [v, ...state.visits.filter((x) => x.id !== v.id)];
    flash(v.id);
    render();
  });
  es.addEventListener('alert', (e) => {
    const a = JSON.parse(e.data);
    state.alerts = [a, ...state.alerts.filter((x) => x.id !== a.id)];
    flash(a.id);
    render();
    chime();
  });
  es.addEventListener('ack', (e) => {
    const a = JSON.parse(e.data);
    state.alerts = state.alerts.map((x) => (x.id === a.id ? a : x));
    render();
  });
  es.addEventListener('reset', load);
}

document.addEventListener('click', async (e) => {
  const ack = e.target.closest('[data-ack]');
  if (ack) {
    ack.disabled = true;
    await fetch(`/api/alerts/${encodeURIComponent(ack.dataset.ack)}/ack`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: state.cfg?.anm?.name?.en || 'ANM' }) });
  }
});

$('#soundBtn').addEventListener('click', (e) => {
  state.sound = !state.sound;
  e.currentTarget.innerHTML = state.sound ? 'आवाज़ चालू है <small>Sound on</small>' : 'आवाज़ चालू करें <small>Sound off</small>';
  if (state.sound) chime();
});

const reset = $('#resetBtn');
let armed = 0;
reset.addEventListener('click', async () => {
  if (!armed) {
    reset.classList.add('is-armed');
    reset.innerHTML = 'पक्का? फिर दबाइए <small>Click again to wipe demo data</small>';
    armed = setTimeout(() => {
      armed = 0;
      reset.classList.remove('is-armed');
      reset.innerHTML = 'डेमो रीसेट <small>Reset demo</small>';
    }, 4000);
    return;
  }
  clearTimeout(armed);
  armed = 0;
  reset.classList.remove('is-armed');
  reset.innerHTML = 'डेमो रीसेट <small>Reset demo</small>';
  await fetch('/api/demo/reset', { method: 'POST' });
});

load().then(connect);
