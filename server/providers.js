// Optional paid services. The app runs fully without any of them:
//  - no SARVAM_API_KEY  → the phone uses the browser's own speech recognition and voice
//  - no ALERT_WEBHOOK_URL → alerts still reach the ANM dashboard live; nothing is posted out
const SARVAM = 'https://api.sarvam.ai';

export const env = {
  sarvamKey: process.env.SARVAM_API_KEY?.trim() || '',
  sttModel: process.env.SARVAM_STT_MODEL?.trim() || 'saaras:v4',
  ttsModel: process.env.SARVAM_TTS_MODEL?.trim() || 'bulbul:v3',
  ttsSpeaker: process.env.SARVAM_TTS_SPEAKER?.trim() || 'priya',
  webhook: process.env.ALERT_WEBHOOK_URL?.trim() || '',
};

export class KeyNotSet extends Error {
  constructor(name) {
    super(`${name} not set`);
    this.code = 'key_not_set';
  }
}

/**
 * Speech to text with Sarvam (Saaras v4). Names from the line list go in as keyterms so
 * "सुनीता देवी" is not heard as "सुनीता देवीजी" or "सुनिधि".
 * Docs: https://docs.sarvam.ai/api/speech-to-text/transcribe
 */
export async function sarvamTranscribe(audio, mime, keyterms = []) {
  if (!env.sarvamKey) throw new KeyNotSet('SARVAM_API_KEY');
  const form = new FormData();
  const ext = mime.includes('ogg') ? 'ogg' : mime.includes('mp4') || mime.includes('m4a') ? 'm4a' : mime.includes('wav') ? 'wav' : 'webm';
  form.append('file', new Blob([audio], { type: mime || 'audio/webm' }), `visit.${ext}`);
  form.append('model', env.sttModel);
  form.append('language_code', 'hi-IN');
  if (env.sttModel.startsWith('saaras')) form.append('mode', 'transcribe');
  if (keyterms.length && env.sttModel === 'saaras:v4') {
    form.append('keyterms', JSON.stringify(keyterms.slice(0, 50).map((k) => String(k).slice(0, 64))));
  }
  const res = await fetch(`${SARVAM}/speech-to-text`, {
    method: 'POST',
    headers: { 'api-subscription-key': env.sarvamKey },
    body: form,
    signal: AbortSignal.timeout(20000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Sarvam STT ${res.status}: ${body?.error?.message || body?.message || 'request failed'}`);
  return { transcript: body.transcript || '', language: body.language_code || 'hi-IN' };
}

/** Text to speech with Sarvam Bulbul. Returns base64 WAV. */
export async function sarvamSpeak(text, lang = 'hi-IN') {
  if (!env.sarvamKey) throw new KeyNotSet('SARVAM_API_KEY');
  const res = await fetch(`${SARVAM}/text-to-speech`, {
    method: 'POST',
    headers: { 'api-subscription-key': env.sarvamKey, 'content-type': 'application/json' },
    body: JSON.stringify({ text: String(text).slice(0, 2500), language_code: lang, model: env.ttsModel, speaker: env.ttsSpeaker, pace: 0.95 }),
    signal: AbortSignal.timeout(20000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.audios?.[0]) throw new Error(`Sarvam TTS ${res.status}: ${body?.error?.message || body?.message || 'no audio'}`);
  return { audio: body.audios[0], mime: 'audio/wav' };
}

/** Post an alert to a Slack- or Discord-style incoming webhook, if one is configured. */
export async function postWebhook(alert) {
  if (!env.webhook) return { sent: false, reason: 'ALERT_WEBHOOK_URL not set' };
  const text = `🔴 ${alert.title.en}\n${alert.reasons.map((r) => `• ${r.en}`).join('\n')}\n${alert.advice.en}\nASHA: ${alert.asha.en} (${alert.ashaPhone})`;
  try {
    const res = await fetch(env.webhook, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, content: text, alert }),
      signal: AbortSignal.timeout(8000),
    });
    return { sent: res.ok, status: res.status };
  } catch (err) {
    return { sent: false, reason: err.message };
  }
}
