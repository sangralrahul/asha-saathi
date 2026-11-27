// Asha Saathi — the ASHA's phone.
// One flow, end to end: she speaks the visit → the record fills → it is read back →
// she says "हाँ" → it is saved (on the phone first) → if there is a danger sign the
// screen turns red, she is told where to send the woman, and with one more "हाँ"
// the ANM gets an alert.
import { parseUtterance, problemsOf, mergeDraft, SYMPTOM_BY_CODE } from './core/parse.js';
import { evaluate } from './core/rules.js';
import { readback, question, SAY } from './core/speak.js';
import { dueSoon, vaccineAnswer, whenHi, whenEn } from './core/vaccines.js';
import { createVoice } from './voice.js';
import { offline } from './offline.js';

const $ = (s) => document.querySelector(s);
const ui = {
  phone: $('#phone'), sayHi: $('#say .hi'), sayEn: $('#say .en'), example: $('#example'), heard: $('#heard'), card: $('#card'),
  danger: $('#danger'), vaccines: $('#vaccines'), choices: $('#choices'), mic: $('#mic'), micHint: $('#micHint'),
  form: $('#typeForm'), input: $('#typeInput'), todayList: $('#todayList'), todayTitle: $('#todayTitle'),
  net: $('#net'), netText: $('#netText'), who: $('#who'), samples: $('#samples'), engine: $('#engine'),
  sim: $('#simOffline'), lang: $('#langBtn'), toast: $('#toast'), guide: $('#guide'),
};

const params = new URLSearchParams(location.search);
const app = {
  state: 'idle',
  lang: params.get('lang') === 'en' ? 'en' : localStorage.getItem('asha.lang') === 'en' ? 'en' : 'hi',
  cfg: null,
  women: [],
  children: [],
  draft: null,
  problem: null,
  retries: 0,
  visit: null,
  turn: 0,
  voiceTurn: false, // last input was spoken → keep the conversation hands-free
  misses: 0, // replies in a row we could not use; after 2 we stop listening on our own
  lastSay: SAY.idle,
};

const MSG = {
  micBlocked: { hi: 'माइक की अनुमति नहीं मिली। ब्राउज़र में माइक चालू कीजिए, या नीचे लिखिए।', en: 'Microphone permission is blocked. Allow the mic in the browser, or type below.' },
  speechBlocked: { hi: 'इस ब्राउज़र में आवाज़ पहचान नहीं चल रही (Brave इसे रोकता है)। Chrome या Edge में खोलिए, या नीचे लिखिए।', en: 'Speech recognition is not working in this browser (Brave blocks it). Open in Chrome or Edge, or type below.' },
  noNetVoice: { hi: 'इंटरनेट नहीं है, इसलिए आवाज़ नहीं पहचानी जा सकी। नीचे लिखिए — रिकॉर्ड फ़ोन में सेव होगा।', en: 'No internet, so speech could not be recognised. Type below — the record will be saved on the phone.' },
  noSpeech: { hi: 'इस ब्राउज़र में आवाज़ पहचान नहीं है। Chrome या Edge में खोलिए, या नीचे लिखिए।', en: 'This browser has no speech recognition. Open in Chrome or Edge, or type below.' },
  switched: { hi: 'Sarvam की चाबी काम नहीं कर रही, ब्राउज़र की आवाज़ पहचान पर आ गए। फिर से बोलिए।', en: 'The Sarvam key is not working, switched to browser speech. Please speak again.' },
  details: (name) => ({ hi: `${name} — बीपी और कोई दिक्कत हो तो बताइए।`, en: `${name} — tell me the BP and any problem.` }),
  newVisit: { hi: 'नया विज़िट', en: 'New visit' },
  yesSave: { hi: 'हाँ, सेव करें', en: 'Yes, save' },
  noChange: { hi: 'नहीं, बदलें', en: 'No, change' },
  discard: { hi: 'छोड़ दें', en: 'Discard' },
  yesAlert: { hi: 'हाँ, ANM को अलर्ट भेजें', en: 'Yes, alert the ANM' },
  noAlert: { hi: 'नहीं', en: 'No' },
  call108: { hi: '108 पर कॉल करें', en: 'Call 108' },
  callAnm: { hi: 'ANM को कॉल करें', en: 'Call the ANM' },
  sendAlertNow: { hi: 'अलर्ट भेजें', en: 'Send alert' },
  danger: { hi: 'खतरे का संकेत', en: 'Danger sign' },
};

const t = (m) => (app.lang === 'en' ? m.en : m.hi);
const gloss = (m) => (app.lang === 'en' ? m.hi : m.en);
const speechLang = () => (app.lang === 'en' ? 'en-IN' : 'hi-IN');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `v-${Date.now()}-${Math.random().toString(16).slice(2)}`);

const voice = createVoice({
  onInterim: (text) => showHeard(text, true),
  onEngineChange: () => renderEngine(),
});

// ---------------------------------------------------------------- speaking
function setSay(msg) {
  app.lastSay = msg;
  ui.sayHi.textContent = t(msg);
  ui.sayEn.textContent = gloss(msg);
  const example = msg === SAY.idle || msg === SAY.noData || msg === SAY.cancelled;
  ui.example.hidden = !example;
  ui.example.textContent = app.lang === 'en' ? '“Sunita Devi, seventh month, BP 150 by 100, swelling in feet”' : '“सुनीता देवी, सातवां महीना, बीपी 150 बटा 100, पैरों में सूजन”';
}

/** Show a line, speak it, and (if she has been talking) listen for the reply. */
async function say(msg, { listen: listenAfter = false, spoken = null } = {}) {
  setSay(msg);
  const turn = app.turn;
  await voice.speak(t(spoken || msg), speechLang());
  if (listenAfter && app.voiceTurn && app.misses < 2 && turn === app.turn && voice.engine !== 'none') listen({ auto: true });
}

function showHeard(text, live = false) {
  ui.heard.hidden = !text;
  ui.heard.textContent = text ? `“${text}”` : '';
  ui.heard.classList.toggle('is-live', live);
}

// ---------------------------------------------------------------- listening
async function listen({ auto = false } = {}) {
  if (voice.listening) {
    if (!auto) voice.stop(); // second tap = "I'm done talking"
    return;
  }
  if (!auto) app.turn++;
  ui.phone.dataset.listening = 'true';
  ui.micHint.innerHTML = app.lang === 'en' ? 'Listening… tap to finish <small>सुन रही हूँ</small>' : 'सुन रही हूँ… बोलकर रुकिए <small>Listening — tap to finish</small>';
  showHeard('');
  try {
    const { text } = await voice.listen();
    ui.phone.dataset.listening = 'false';
    app.voiceTurn = true;
    await handle(text);
  } catch (e) {
    ui.phone.dataset.listening = 'false';
    voiceError(e, auto);
  } finally {
    ui.phone.dataset.listening = voice.listening ? 'true' : 'false';
    renderMicHint();
  }
}

function voiceError(e, auto) {
  switch (e.code) {
    case 'aborted':
      return;
    case 'no-speech':
      if (!auto) setSay(SAY.unclear);
      return;
    case 'switched':
      return setSay(MSG.switched);
    case 'not-allowed':
    case 'service-not-allowed':
    case 'audio-capture':
      return setSay(MSG.micBlocked);
    case 'network':
      return setSay(offline.isOnline() ? MSG.speechBlocked : MSG.noNetVoice);
    case 'unsupported':
    case 'language-not-supported':
      return setSay(MSG.noSpeech);
    default:
      return setSay(SAY.unclear);
  }
}

function renderMicHint() {
  ui.micHint.innerHTML = app.lang === 'en' ? 'Tap and speak <small>दबाइए और बोलिए</small>' : 'दबाइए और बोलिए <small>Tap and speak</small>';
}

// ---------------------------------------------------------------- conversation
function parse(text, expect = null) {
  return parseUtterance(text, { beneficiaries: app.women, expect });
}

async function handle(raw) {
  const text = String(raw || '').trim();
  if (!text) return;
  app.turn++;
  voice.cancelSpeech();
  showHeard(text);
  switch (app.state) {
    case 'ask':
      return onAnswer(text);
    case 'confirm':
      return onConfirm(text);
    case 'correct':
      return onCorrection(text);
    case 'danger':
      return onDangerReply(text);
    default:
      return onNew(text);
  }
}

function setState(s) {
  app.state = s;
  ui.phone.dataset.state = s;
  document.querySelector('.talk').scrollTop = 0;
  renderSamples();
}

function resetScreen() {
  ui.phone.classList.remove('is-danger');
  ui.card.hidden = true;
  ui.danger.hidden = true;
  ui.vaccines.hidden = true;
  ui.choices.innerHTML = '';
}

function newVisit() {
  app.misses = 0;
  app.draft = null;
  app.problem = null;
  app.visit = null;
  resetScreen();
  showHeard('');
  setState('idle');
  setSay(SAY.idle);
}

async function onNew(text) {
  resetScreen();
  const parsed = parse(text);
  if (parsed.intent === 'vaccines') return showVaccines();
  if (parsed.intent === 'unknown') {
    setState('idle');
    app.misses++;
    return say(SAY.noData, { listen: true });
  }
  app.draft = mergeDraft({ id: newId(), createdAt: new Date().toISOString() }, parsed);
  app.detailsAsked = false;
  app.strayAsked = false;
  fillFromLineList(app.draft);
  return proceed();
}

function hasClinicalData(d) {
  return Boolean(d.bp || d.hb || d.weight || d.symptoms?.length || (d.month && d.month.source !== 'line_list'));
}

/** Ask for whatever is missing or doubtful; when nothing is, read the record back. */
function proceed() {
  const problems = problemsOf(app.draft).filter((p) => !(p.field === 'stray' && app.strayAsked));
  if (problems.length) return ask(problems[0]);
  if (!hasClinicalData(app.draft) && !app.detailsAsked) return ask({ field: 'details' });
  return confirm();
}

function ask(problem) {
  if (app.problem?.field !== problem.field) {
    app.retries = 0;
    app.misses = 0;
  }
  app.problem = problem;
  setState('ask');
  renderCard(app.draft, problem.field);
  renderChoices([{ label: MSG.discard, text: true, run: discard }]);
  const q = problem.field === 'details' ? MSG.details(app.draft.name?.text || '') : question(problem);
  return say(q, { listen: true });
}

const ANSWERED = {
  name: (d) => Boolean(d.name?.text),
  bp: (d) => Boolean(d.bp?.sys),
  stray: (d) => Boolean(d.bp?.sys),
  month: (d) => Boolean(d.month?.value),
  hb: (d) => Boolean(d.hb?.value),
  weight: (d) => Boolean(d.weight?.value),
  details: () => true,
};

function onAnswer(text) {
  const p = app.problem;
  const expect = { stray: 'bp', details: null }[p.field] ?? p.field;
  const parsed = parse(text, expect);
  const d = app.draft;

  if (p.field === 'stray') {
    app.strayAsked = true;
    // "हाँ, बीपी है" about the two loose numbers → that is the BP, read back for a final yes
    if (!parsed.fields.bp && parsed.yesNo === 'yes' && d.stray?.length === 2) {
      const [a, b] = d.stray;
      parsed.fields.bp = { sys: Math.max(a, b), dia: Math.min(a, b) };
    }
    d.stray = [];
  }
  if (['bp', 'stray'].includes(p.field)) delete d.bp;
  if (['month', 'hb', 'weight'].includes(p.field)) delete d[p.field];
  if (p.field === 'details') app.detailsAsked = true;

  app.draft = mergeDraft(d, parsed, { replaceName: p.field === 'name' });
  fillFromLineList(app.draft);

  if (!ANSWERED[p.field](app.draft)) {
    app.retries++;
    app.misses++;
    if (app.retries < 2) return ask(p);
    // Two tries and still no clear value: leave it out rather than guess.
    if (p.field === 'name') return ask(p);
  }
  return proceed();
}

function confirm() {
  app.misses = 0;
  setState('confirm');
  renderCard(app.draft);
  renderChoices([
    { label: MSG.yesSave, run: save },
    { label: MSG.noChange, quiet: true, run: () => askCorrection() },
    { label: MSG.discard, text: true, run: discard },
  ]);
  return say(readback(app.draft), { listen: true });
}

function askCorrection() {
  setState('correct');
  renderChoices([{ label: MSG.discard, text: true, run: discard }]);
  return say(SAY.whatChange, { listen: true });
}

function onConfirm(text) {
  const parsed = parse(text);
  const heardName = parsed.fields.name;
  const nameChanged = heardName && heardName.text !== app.draft.name?.text && (heardName.source === 'line_list' || parsed.yesNo === 'no');
  if (parsed.hasData || nameChanged) return applyCorrection(parsed, nameChanged);
  if (parsed.yesNo === 'yes') return save();
  if (parsed.yesNo === 'no') return askCorrection();
  app.misses++;
  return say(SAY.yesOrNo, { listen: true });
}

function onCorrection(text) {
  const parsed = parse(text);
  if (parsed.hasData || parsed.fields.name) return applyCorrection(parsed, Boolean(parsed.fields.name));
  if (parsed.yesNo === 'yes') return save();
  app.misses++;
  return say(SAY.whatChange, { listen: true });
}

function applyCorrection(parsed, replaceName) {
  app.draft = mergeDraft(app.draft, parsed, { replaceName });
  app.detailsAsked = true;
  fillFromLineList(app.draft);
  return proceed();
}

function discard() {
  app.turn++;
  voice.cancelSpeech();
  newVisit();
  setSay(SAY.cancelled);
}

function fillFromLineList(d) {
  const w = d.name?.beneficiaryId ? app.women.find((x) => x.id === d.name.beneficiaryId) : null;
  if (!w) {
    delete d.lineList;
    if (d.month?.source === 'line_list') delete d.month;
    return;
  }
  d.name.en ||= w.name.en;
  d.lineList = { husband: w.husband, ward: w.ward };
  if (!d.month && w.month) d.month = { value: w.month, source: 'line_list' };
}

// ---------------------------------------------------------------- saving
function payload(v) {
  const { risk, synced, alert, ackAt, ...rest } = v;
  return rest;
}

async function save() {
  const d = app.draft;
  const visit = {
    id: d.id,
    createdAt: d.createdAt,
    beneficiaryId: d.name?.beneficiaryId || null,
    name: { text: d.name.text, en: d.name.en || '' },
    month: d.month?.value ?? null,
    bp: d.bp?.sys ? { sys: d.bp.sys, dia: d.bp.dia } : null,
    hb: d.hb?.value ?? null,
    weight: d.weight?.value ?? null,
    symptoms: d.symptoms || [],
    transcripts: d.transcripts || [],
    lang: app.lang,
    savedOffline: false,
  };
  visit.risk = evaluate({ bp: visit.bp, hb: visit.hb === null ? null : { value: visit.hb }, symptoms: visit.symptoms });
  visit.synced = false;
  offline.upsertVisit(visit);
  app.visit = visit;

  app.misses = 0;
  let sent = false;
  try {
    const r = await offline.post('/api/visits', payload(visit));
    sent = r.ok;
    if (sent) offline.patchVisit(visit.id, { synced: true });
  } catch {
    visit.savedOffline = true;
    offline.upsertVisit(visit);
    offline.enqueue({ kind: 'visit', body: payload(visit) });
  }
  renderToday();
  renderNet();

  if (visit.risk.level !== 'normal') return showDanger(visit);
  setState('done');
  renderCard(d, null, visit.risk);
  renderChoices([{ label: MSG.newVisit, run: newVisit }]);
  return say(sent ? SAY.saved : SAY.savedOffline);
}

const spokenNumbers = (s, lang) => s.replace(/(\d+)\/(\d+)/g, lang === 'en' ? '$1 over $2' : '$1 बटा $2').replace(/\s—\s/g, ', ');

function showDanger(visit) {
  setState('danger');
  ui.phone.classList.add('is-danger');
  ui.card.hidden = true;
  const { risk } = visit;
  const urgent = risk.level === 'urgent';
  ui.danger.hidden = false;
  ui.danger.innerHTML = `
    <h3>${esc(t(MSG.danger))}</h3>
    <ul>${risk.reasons.map((r) => `<li>${esc(t(r))}</li>`).join('')}</ul>
    <p class="advice">${esc(t(risk.advice))}<small>${esc(gloss(risk.advice))}</small></p>`;
  renderChoices([
    { label: MSG.yesAlert, run: sendAlert },
    { label: MSG.noAlert, quiet: true, run: skipAlert },
    ...(urgent ? [{ label: MSG.call108, quiet: true, href: 'tel:108' }] : []),
  ]);
  const reasonsHi = risk.reasons.map((r) => spokenNumbers(r.hi, 'hi')).join('। ');
  const reasonsEn = risk.reasons.map((r) => spokenNumbers(r.en, 'en')).join('. ');
  return say(SAY.askAlert, {
    listen: true,
    spoken: {
      hi: `खतरे का संकेत। ${reasonsHi}। ${risk.advice.hi} ${SAY.askAlert.hi}`,
      en: `Danger sign. ${reasonsEn}. ${risk.advice.en} ${SAY.askAlert.en}`,
    },
  });
}

function onDangerReply(text) {
  const parsed = parse(text);
  if (parsed.yesNo === 'yes') return sendAlert();
  if (parsed.yesNo === 'no') return skipAlert();
  app.misses++;
  return say(SAY.yesOrNo, { listen: true });
}

async function sendAlert() {
  app.turn++;
  const v = app.visit;
  const body = { id: `al-${v.id}`, visitId: v.id, createdAt: new Date().toISOString(), visit: payload(v) };
  let sent = false;
  try {
    const r = await offline.post('/api/alerts', body);
    sent = r.ok;
    if (!sent) toast({ hi: r.data?.message || 'अलर्ट नहीं गया', en: r.data?.message || 'Alert was not accepted' });
  } catch {
    offline.enqueue({ kind: 'alert', body });
  }
  offline.patchVisit(v.id, { alert: sent ? 'sent' : 'queued' });
  setState('alerted');
  const anm = app.cfg?.anm;
  renderChoices([
    { label: MSG.newVisit, run: newVisit },
    ...(anm?.phone ? [{ label: MSG.callAnm, quiet: true, href: `tel:${anm.phone.replace(/\s/g, '')}` }] : []),
    ...(v.risk.level === 'urgent' ? [{ label: MSG.call108, quiet: true, href: 'tel:108' }] : []),
  ]);
  renderToday();
  renderNet();
  return say(sent ? SAY.alertSent : SAY.alertQueued);
}

function skipAlert() {
  app.turn++;
  setState('alerted');
  renderChoices([
    { label: MSG.sendAlertNow, run: sendAlert },
    { label: MSG.newVisit, quiet: true, run: newVisit },
  ]);
  return say(SAY.alertSkipped);
}

// ---------------------------------------------------------------- vaccines
function showVaccines() {
  setState('vaccines');
  const list = dueSoon(app.children, new Date(), 7);
  const answer = vaccineAnswer(list);
  ui.vaccines.hidden = false;
  ui.vaccines.innerHTML = list.length
    ? `<ol>${list
        .map(
          (x) => `<li><b>${esc(t(x.child.name))} <small>(${app.lang === 'en' ? 'mother' : 'माँ'}: ${esc(t(x.child.mother))})</small></b>
          <span class="when ${x.inDays < 0 ? 'is-late' : ''}">${esc(app.lang === 'en' ? whenEn(x.inDays) : whenHi(x.inDays))}</span>
          <span class="doses">${esc(t(x.group))}: ${esc(x.group.vaccines.join(', '))}</span></li>`,
        )
        .join('')}</ol>`
    : '';
  renderChoices([{ label: MSG.newVisit, quiet: true, run: newVisit }]);
  const head = list.length ? { hi: `इस हफ़्ते ${list.length} बच्चों के टीके`, en: `${list.length} children due this week` } : answer;
  setSay(head);
  voice.speak(t(answer), speechLang());
}

// ---------------------------------------------------------------- rendering
function renderCard(d, askField = null, risk = null) {
  if (!d) return;
  ui.card.hidden = false;
  const L = app.lang === 'en';
  const w = d.lineList;
  const sub = d.name?.beneficiaryId
    ? L ? `On line list, husband ${w?.husband?.en}, ward ${w?.ward}` : `लाइन लिस्ट में, पति ${w?.husband?.hi}, वार्ड ${w?.ward}`
    : d.name?.text ? (L ? 'Not on the line list yet' : 'लाइन लिस्ट में नहीं — नई महिला') : '';
  const ask = (field) => (askField === field ? ' class="is-ask"' : '');
  const high = d.bp?.sys && (d.bp.sys >= 140 || d.bp.dia >= 90);
  const rows = [];
  rows.push([L ? 'Month' : 'महीना', d.month?.value ? `${d.month.value}${d.month.source === 'line_list' ? `<small>${L ? 'from register' : 'रजिस्टर से'}</small>` : ''}` : '—', 'month']);
  rows.push([L ? 'BP' : 'बीपी', d.bp?.sys ? `<span class="bp ${high ? 'is-high' : ''}">${d.bp.sys}/${d.bp.dia}</span>` : '—', askField === 'stray' ? 'stray' : 'bp']);
  if (d.hb || askField === 'hb') rows.push([L ? 'Hb' : 'एचबी', d.hb?.value ? `${d.hb.value} <small>g/dl</small>` : '—', 'hb']);
  if (d.weight || askField === 'weight') rows.push([L ? 'Weight' : 'वज़न', d.weight?.value ? `${d.weight.value} <small>kg</small>` : '—', 'weight']);
  const sym = (d.symptoms || []).map((c) => (L ? SYMPTOM_BY_CODE[c]?.en : SYMPTOM_BY_CODE[c]?.hi) || c);
  rows.push([L ? 'Problems' : 'दिक्कत', sym.length ? esc(sym.join(', ')) : '—', 'details']);
  const sticker = risk ? `is-${risk.sticker}` : '';
  ui.card.innerHTML = `
    <div class="card-head"><span class="sticker ${sticker}" title="${risk ? (risk.sticker === 'red' ? 'High risk' : 'No danger sign') : ''}"></span>
      <div><div class="card-name"${ask('name')}>${esc(d.name?.text || (L ? 'Name?' : 'नाम?'))}</div><div class="card-sub">${esc(sub)}</div></div></div>
    <dl>${rows.map(([k, v, f]) => `<dt>${k}</dt><dd${ask(f)}>${v}</dd>`).join('')}</dl>`;
}

function renderChoices(list) {
  ui.choices.innerHTML = '';
  for (const c of list) {
    const node = document.createElement(c.href ? 'a' : 'button');
    node.className = `btn${c.quiet ? ' is-quiet' : ''}${c.text ? ' is-text' : ''}`;
    if (c.href) node.href = c.href;
    else node.type = 'button';
    node.innerHTML = `${esc(t(c.label))} <small>${esc(gloss(c.label))}</small>`;
    if (c.run) {
      node.addEventListener('click', () => {
        app.voiceTurn = false;
        app.turn++;
        voice.cancelSpeech();
        c.run();
      });
    }
    ui.choices.append(node);
  }
}

function renderToday() {
  const today = new Date().toDateString();
  const list = offline.visits().filter((v) => new Date(v.createdAt).toDateString() === today);
  const L = app.lang === 'en';
  ui.todayTitle.textContent = L ? `Today's visits (${list.length})` : `आज के विज़िट (${list.length})`;
  if (!list.length) {
    ui.todayList.innerHTML = `<li class="empty">${L ? 'No visits yet.' : 'अभी कोई विज़िट नहीं।'}</li>`;
    return;
  }
  ui.todayList.innerHTML = list
    .map((v) => {
      const time = new Date(v.createdAt).toLocaleTimeString(L ? 'en-IN' : 'hi-IN', { hour: 'numeric', minute: '2-digit' });
      const status = !v.synced
        ? L ? 'on phone' : 'फ़ोन में'
        : v.alert === 'seen' ? (L ? 'ANM saw alert' : 'ANM ने देखा')
        : v.alert === 'sent' ? (L ? 'alert sent' : 'अलर्ट गया')
        : v.alert === 'queued' ? (L ? 'alert waiting' : 'अलर्ट बाकी')
        : L ? 'sent' : 'भेजा';
      const bp = v.bp ? ` — ${v.bp.sys}/${v.bp.dia}` : '';
      return `<li><span class="sticker is-${v.risk?.sticker || 'green'}"></span><span>${esc(L && v.name.en ? v.name.en : v.name.text)}${bp}</span><span class="meta">${time}<br>${status}</span></li>`;
    })
    .join('');
}

function renderNet() {
  const on = offline.isOnline();
  const waiting = offline.pending().length;
  const L = app.lang === 'en';
  ui.net.classList.toggle('is-off', !on);
  ui.netText.textContent = on
    ? waiting ? (L ? `Sending ${waiting}` : `${waiting} भेज रहे`) : L ? 'Online' : 'ऑनलाइन'
    : waiting ? (L ? `Offline, ${waiting} waiting` : `ऑफ़लाइन, ${waiting} बाकी`) : L ? 'Offline' : 'ऑफ़लाइन';
}

async function renderEngine() {
  if (!ui.engine) return;
  const e = voice.engine;
  const noHindiVoice = e !== 'none' && !(await voice.hasHindiVoice());
  ui.engine.textContent =
    (noHindiVoice ? 'This device has no Hindi voice installed, so replies are shown on screen only. ' : '') +
    e === 'sarvam' ? 'Sarvam Saaras v4 hears the visit (line-list names are passed as key terms); Bulbul v3 speaks back.'
    : e === 'browser' ? "The browser's own Hindi speech recognition — free, no key. Works in Chrome and Edge; Brave blocks it."
    : 'This browser has no speech recognition. Open the page in Chrome or Edge, or type in the box under the mic.';
  ui.mic.disabled = e === 'none';
}

const SAMPLES = {
  hi: {
    start: [
      { text: 'सुनीता देवी, सातवाँ महीना, बीपी 150 बटा 100, पैरों में सूजन', note: 'High BP: red screen, then the ANM alert' },
      { text: 'पूजा कुमारी, पांचवां महीना, बीपी 110 बटा 70, सब ठीक है', note: 'Normal visit: green sticker' },
      { text: 'रेखा देवी आठवां महीना, बीपी एक सौ साठ बटा एक सौ दस, सिर दर्द और धुंधला दिख रहा है', note: 'Severe: call 108. Numbers spoken as words' },
      { text: 'ममता देवी छठा महीना बीपी 15 बटा 100', note: 'Impossible reading: asks again, never guesses' },
      { text: 'इस हफ़्ते किस बच्चे का टीका है?', note: 'A question instead of a form' },
    ],
    confirm: [{ text: 'हाँ' }, { text: 'नहीं, बीपी 140 बटा 90' }],
    correct: [{ text: 'बीपी 140 बटा 90' }],
    danger: [{ text: 'हाँ, भेज दो' }, { text: 'नहीं' }],
    ask: { bp: '150 बटा 100', stray: 'बीपी 150 बटा 100', month: 'छठा महीना', name: 'ममता देवी', hb: 'एचबी 9', weight: 'वज़न 55 किलो', details: 'बीपी 120 बटा 80, सब ठीक है' },
  },
  en: {
    start: [
      { text: 'Sunita Devi, seventh month, BP 150 by 100, swelling in feet', note: 'High BP: red screen, then the ANM alert' },
      { text: 'Pooja Kumari, fifth month, BP 110 by 70, all fine', note: 'Normal visit: green sticker' },
      { text: 'Rekha Devi, eighth month, BP one sixty by one ten, headache and blurred vision', note: 'Severe: call 108' },
      { text: 'Mamta Devi sixth month BP 15 by 100', note: 'Impossible reading: asks again, never guesses' },
      { text: 'Which child is due a vaccine this week?', note: 'A question instead of a form' },
    ],
    confirm: [{ text: 'yes' }, { text: 'no, BP 140 by 90' }],
    correct: [{ text: 'BP 140 by 90' }],
    danger: [{ text: 'yes, send it' }, { text: 'no' }],
    ask: { bp: '150 by 100', stray: 'BP 150 by 100', month: 'sixth month', name: 'Mamta Devi', hb: 'Hb 9', weight: 'weight 55 kg', details: 'BP 120 by 80, all fine' },
  },
};

function renderSamples() {
  if (!ui.samples) return;
  const S = SAMPLES[app.lang];
  let list;
  if (app.state === 'ask') list = [{ text: S.ask[app.problem?.field] || S.ask.bp, note: app.lang === 'en' ? 'Answer the question' : 'Answer the question' }];
  else if (S[app.state]) list = S[app.state];
  else list = S.start;
  ui.samples.innerHTML = '';
  for (const s of list) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `${esc(s.text)}${s.note ? `<small>${esc(s.note)}</small>` : ''}`;
    b.addEventListener('click', () => {
      app.voiceTurn = false;
      handle(s.text);
    });
    li.append(b);
    ui.samples.append(li);
  }
}

let toastTimer = 0;
function toast(msg, kind = '') {
  ui.toast.textContent = t(msg);
  ui.toast.className = `toast is-on ${kind ? `is-${kind}` : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (ui.toast.className = 'toast'), 4200);
}

function applyLang() {
  document.documentElement.lang = app.lang === 'en' ? 'en' : 'hi';
  voice.setLang(app.lang);
  ui.lang.textContent = app.lang === 'en' ? 'हिंदी' : 'English';
  const a = app.cfg?.asha;
  const p = app.cfg?.place;
  if (a && p) ui.who.textContent = app.lang === 'en' ? `${a.name.en}, ASHA — ${p.village.en}` : `${a.name.hi}, आशा — ${p.village.hi}`;
  ui.input.placeholder = app.lang === 'en' ? 'or type here' : 'या यहाँ लिखिए';
  setSay(app.lastSay);
  renderMicHint();
  renderSamples();
  renderToday();
  renderNet();
  if (app.draft && !ui.card.hidden) renderCard(app.draft, app.state === 'ask' ? app.problem?.field : null, app.state === 'done' ? app.visit?.risk : null);
}

// ---------------------------------------------------------------- sync + live updates
async function sync() {
  renderNet();
  if (!offline.isOnline() || !offline.pending().length) return;
  const n = await offline.flush((item, r) => {
    if (item.kind === 'visit' && r.ok) offline.patchVisit(item.body.id, { synced: true });
    if (item.kind === 'alert' && r.ok) offline.patchVisit(item.body.visitId, { alert: 'sent', synced: true });
  });
  renderToday();
  renderNet();
  if (n) toast({ hi: `नेट आ गया — ${n} रिकॉर्ड भेज दिए।`, en: `Back online — ${n} records sent.` }, 'good');
}

function listenForAnm() {
  if (!('EventSource' in window)) return;
  const es = new EventSource('/api/events');
  es.addEventListener('ack', (e) => {
    const a = JSON.parse(e.data);
    const v = offline.visits().find((x) => x.id === a.visitId);
    if (!v) return;
    offline.patchVisit(v.id, { alert: 'seen', ackAt: a.ackAt });
    renderToday();
    const who = app.cfg?.anm?.short || { hi: 'ANM', en: 'ANM' };
    toast({ hi: `${who.hi} ने ${v.name.text} का अलर्ट देख लिया।`, en: `${who.en} has seen the alert for ${v.name.en || v.name.text}.` }, 'good');
  });
  es.addEventListener('reset', () => {
    offline.clear();
    renderToday();
    renderNet();
    newVisit();
  });
}

async function getJson(url, cacheKey) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    localStorage.setItem(cacheKey, JSON.stringify(data));
    return data;
  } catch {
    try {
      return JSON.parse(localStorage.getItem(cacheKey));
    } catch {
      return null;
    }
  }
}

// ---------------------------------------------------------------- boot
async function boot() {
  const [cfg, lineList] = await Promise.all([getJson('/api/config', 'asha.cfg'), getJson('/api/line-list', 'asha.lineList')]);
  app.cfg = cfg || {};
  app.women = lineList?.women || [];
  app.children = lineList?.children || [];
  voice.init(app.cfg);

  ui.mic.addEventListener('click', () => {
    app.turn++;
    voice.cancelSpeech();
    listen({ auto: false });
  });
  ui.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = ui.input.value.trim();
    if (!text) return;
    ui.input.value = '';
    app.voiceTurn = false;
    handle(text);
  });
  ui.lang.addEventListener('click', () => {
    app.lang = app.lang === 'en' ? 'hi' : 'en';
    localStorage.setItem('asha.lang', app.lang);
    applyLang();
  });
  if (ui.sim) {
    ui.sim.checked = offline.simulated;
    ui.sim.addEventListener('change', () => {
      offline.simulated = ui.sim.checked;
      sync();
    });
  }
  if (ui.guide && matchMedia('(max-width: 899px)').matches) ui.guide.open = false;
  window.addEventListener('online', sync);
  window.addEventListener('offline', renderNet);
  setInterval(sync, 8000);

  newVisit();
  applyLang();
  renderEngine();
  listenForAnm();
  sync();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  window.ashaSaathi = { handle, state: () => app.state, draft: () => app.draft }; // used by the automated UI test
}

boot();
