// Voice in and out.
//  Listening:  Sarvam Saaras (server holds the key) when configured, else the browser's own
//              speech recognition (Chrome, Edge, Safari, Android) — free, no key.
//  Speaking:   Sarvam Bulbul when configured, else the browser's Hindi voice, else silent
//              (every sentence is also on screen in large type).

const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

function voiceError(code, message) {
  return Object.assign(new Error(message || code), { code });
}

export function createVoice({ onInterim = () => {}, onEngineChange = () => {} } = {}) {
  let engine = 'none'; // 'sarvam' | 'browser' | 'none'
  let serverVoice = false;
  let lang = 'hi-IN';
  let active = null;
  let audio = null;
  let speaking = false;

  const canRecord = () => typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  function init(config) {
    serverVoice = Boolean(config?.voice?.sarvam);
    engine = serverVoice && canRecord() ? 'sarvam' : SR ? 'browser' : 'none';
    onEngineChange(engine);
    return engine;
  }

  function fallBackToBrowser() {
    serverVoice = false;
    engine = SR ? 'browser' : 'none';
    onEngineChange(engine);
  }

  // ---------- listening ----------
  function listenBrowser(maxMs) {
    return new Promise((resolve, reject) => {
      const rec = new SR();
      rec.lang = lang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let finalText = '';
      let interim = '';
      let confidence = 0;
      let settled = false;
      const timer = setTimeout(() => rec.stop(), maxMs);
      const settle = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        active = null;
        fn(value);
      };
      rec.onresult = (e) => {
        interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) {
            finalText += `${r[0].transcript} `;
            confidence = r[0].confidence || confidence;
          } else interim += r[0].transcript;
        }
        onInterim(`${finalText}${interim}`.trim());
      };
      rec.onerror = (e) => settle(reject, voiceError(e.error || 'error'));
      rec.onend = () => {
        const text = (finalText || interim).trim(); // stop() early can leave only interim text
        if (text) settle(resolve, { text, confidence, engine: 'browser' });
        else settle(reject, voiceError('no-speech'));
      };
      active = { stop: () => rec.stop(), abort: () => rec.abort() };
      try {
        rec.start();
      } catch {
        settle(reject, voiceError('start-failed'));
      }
    });
  }

  async function listenSarvam(maxMs) {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
    } catch (e) {
      throw voiceError(e.name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture');
    }
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    const started = performance.now();
    let lastLoud = started;
    let spoke = false;
    let stopReason = null;
    let raf = 0;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => rec.state === 'recording' && rec.stop(), Math.min(maxMs, 28000)); // REST limit is 30 s
      const cleanup = () => {
        cancelAnimationFrame(raf);
        clearTimeout(timer);
        stream.getTracks().forEach((t) => t.stop());
        ctx.close().catch(() => {});
        active = null;
      };
      // Stop on its own after 1.4 s of quiet, so her hands stay free.
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / buf.length);
        const now = performance.now();
        if (rms > 0.035) {
          spoke = true;
          lastLoud = now;
        }
        if (spoke && now - lastLoud > 1400) return rec.state === 'recording' && rec.stop();
        if (!spoke && now - started > 7000) {
          stopReason = 'no-speech';
          return rec.state === 'recording' && rec.stop();
        }
        raf = requestAnimationFrame(tick);
      };
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        cleanup();
        if (stopReason) return reject(voiceError(stopReason));
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        onInterim('…');
        try {
          const res = await fetch('/api/stt', { method: 'POST', headers: { 'content-type': blob.type }, body: blob });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) throw voiceError(body.error === 'key_not_set' ? 'key_not_set' : 'stt_failed', body.message);
          const text = String(body.transcript || '').trim();
          if (!text) throw voiceError('no-speech');
          onInterim(text);
          resolve({ text, confidence: 1, engine: 'sarvam' });
        } catch (e) {
          reject(e.code ? e : voiceError('network'));
        }
      };
      active = {
        stop: () => rec.state === 'recording' && rec.stop(),
        abort: () => {
          stopReason = 'aborted';
          if (rec.state === 'recording') rec.stop();
        },
      };
      rec.start();
      raf = requestAnimationFrame(tick);
    });
  }

  async function listen({ maxMs = 12000 } = {}) {
    cancelSpeech();
    if (engine === 'sarvam') {
      try {
        return await listenSarvam(maxMs);
      } catch (e) {
        if (['key_not_set', 'stt_failed'].includes(e.code) && SR) {
          fallBackToBrowser();
          throw voiceError('switched', e.message);
        }
        throw e;
      }
    }
    if (engine === 'browser') return listenBrowser(maxMs);
    throw voiceError('unsupported');
  }

  // ---------- speaking ----------
  let voicesReady = null;
  function voices() {
    if (!('speechSynthesis' in window)) return Promise.resolve([]);
    const now = speechSynthesis.getVoices();
    if (now.length) return Promise.resolve(now);
    voicesReady ||= new Promise((resolve) => {
      const done = () => resolve(speechSynthesis.getVoices());
      speechSynthesis.addEventListener?.('voiceschanged', done, { once: true });
      setTimeout(done, 1500);
    });
    return voicesReady;
  }

  async function pickVoice(l) {
    const list = await voices();
    const base = l.slice(0, 2);
    const matches = list.filter((v) => v.lang?.replace('_', '-').toLowerCase().startsWith(base));
    const exact = matches.filter((v) => v.lang.replace('_', '-').toLowerCase() === l.toLowerCase());
    const pool = exact.length ? exact : matches;
    return pool.find((v) => /google|natural|neural|swara|madhur|kalpana|hemant/i.test(v.name)) || pool[0] || null;
  }

  function playBase64(b64, mime) {
    return new Promise((resolve) => {
      audio = new Audio(`data:${mime};base64,${b64}`);
      audio.onended = audio.onerror = () => resolve(true);
      audio.play().catch(() => resolve(false));
    });
  }

  /** Speak a line. Resolves when finished (or immediately if no voice is available). */
  async function speak(text, l = lang) {
    cancelSpeech();
    if (!text) return false;
    speaking = true;
    try {
      if (serverVoice && navigator.onLine) {
        try {
          const res = await fetch('/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, lang: l.startsWith('en') ? 'en' : 'hi' }) });
          if (res.ok) {
            const { audio: b64, mime } = await res.json();
            if (speaking) return await playBase64(b64, mime);
          }
        } catch {
          /* fall through to the browser voice */
        }
      }
      if (!speaking || !('speechSynthesis' in window)) return false;
      const v = await pickVoice(l);
      if (!v && l.startsWith('hi')) return false; // no Hindi voice: the screen still shows the text
      return await new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = l;
        if (v) u.voice = v;
        u.rate = l.startsWith('hi') ? 0.95 : 1;
        // Some browsers never fire onend; never let that stall the conversation.
        const guard = setTimeout(() => resolve(true), Math.min(16000, 1800 + text.length * 85));
        u.onend = u.onerror = () => {
          clearTimeout(guard);
          resolve(true);
        };
        speechSynthesis.speak(u);
      });
    } finally {
      speaking = false;
    }
  }

  function cancelSpeech() {
    speaking = false;
    if (audio) {
      audio.pause();
      audio = null;
    }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  return {
    init,
    listen,
    stop: () => active?.stop(),
    abort: () => active?.abort(),
    speak,
    cancelSpeech,
    setLang(l) {
      lang = l === 'en' ? 'en-IN' : 'hi-IN';
    },
    get engine() {
      return engine;
    },
    get listening() {
      return Boolean(active);
    },
    hasHindiVoice: async () => Boolean(await pickVoice('hi-IN')) || serverVoice,
  };
}
