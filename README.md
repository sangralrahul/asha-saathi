# आशा साथी · Asha Saathi

**An ASHA worker speaks her home-visit notes in Hindi. The app fills the record, reads it back for a "हाँ", and if there is a danger sign it turns red, tells her where to send the woman, and alerts the ANM the same minute.**

Build for Bharat · Round 2 · Theme: **Healthcare access** · Solo entry by Rahul Sangral

![Read-back, red danger screen, and asking again when a number looks wrong](docs/phone-flow.png)

## Run it

```bash
docker compose up
```

Then open **http://localhost:3000** in **Chrome or Edge** and allow the microphone.

| Page | What it is |
|---|---|
| http://localhost:3000 | The ASHA's phone app (the main screen) |
| http://localhost:3000/anm | The ANM's dashboard, where alerts arrive live |
| http://localhost:3000/demo | Both side by side, handy for a walkthrough |

No `.env` and no API keys are needed. Voice works out of the box through the browser's own speech recognition.
Without a microphone, click any example sentence on the right of the phone, or type in the box under the mic.

> Brave blocks the browser speech service. Use Chrome or Edge, or set a Sarvam key (below).
> On a phone, open the app over HTTPS (or `localhost`); browsers only allow the microphone on secure pages.

### Live demo on Vercel

**Live:** https://asha-saathi-dun.vercel.app — open [`/demo`](https://asha-saathi-dun.vercel.app/demo) to see the phone and the ANM dashboard side by side.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fsangralrahul%2Fasha-saathi)

The same server code runs on Vercel: Vercel serves `public/` and sends everything else to `api/index.js`, which hands each request to the handler in `server/server.js`.

Vercel can run several copies of the server at once, and each copy has its own memory. So that a phone and a dashboard landing on different copies still see the same visits and alerts, connect a free Upstash Redis database: in the Vercel project, open **Storage**, create **Upstash for Redis**, connect it to the project, then redeploy. Vercel adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`, and the server keeps one shared record there (`server/kv.js`, no npm package). `/api/health` shows `"store":"shared"` when it is on.

What still differs from Docker:

- The shared record starts a fresh demo village each day (India time), and **डेमो रीसेट / Reset demo** on the dashboard clears it at any time.
- Vercel ends the live connection every 50 seconds; the browser reconnects at once and is sent any alert it missed.

## The one flow, end to end

1. **She speaks.** She taps the mic once and says, in her own words:
   *"सुनीता देवी, सातवाँ महीना, बीपी 150 बटा 100, पैरों में सूजन"*
2. **The record fills.** Name, month, BP and symptoms land in the visit card. The name is matched to her line list, so the card shows the husband's name and ward from the register.
3. **She hears it back.** *"सुनीता देवी, सातवां महीना, बीपी 150 बटा 100, पैरों में सूजन। सही है?"* The app then listens on its own. She says **हाँ** to save, or corrects one thing: *"नहीं, बीपी 140 बटा 90"*.
4. **Danger sign → red screen.** BP 140/90 or above turns the whole screen red, like the PMSMA red sticker on the MCP card. It says *"आज ही PHC भेजिए"* and asks *"क्या ANM दीदी को अलर्ट भेजूँ?"*
5. **She says हाँ → the ANM gets it.** The alert appears on the ANM dashboard with a chime. When the ANM marks it seen, the ASHA's phone shows *"सुमन दीदी ने अलर्ट देख लिया"*.

It **never guesses a number**. "बीपी 15 बटा 100" makes it ask again. A lone "बीपी 150" makes it ask for both numbers. Two unlabelled numbers make it ask what they are. Nothing is saved until she says हाँ to the read-back.

**No internet?** The visit and the alert are saved on the phone and sent, in order, when the signal returns. Tick *Simulate no internet* on the demo page to see it.

**Also by voice:** *"इस हफ़्ते किस बच्चे का टीका है?"* lists the children due this week from the National Immunization Schedule.

![ANM dashboard](docs/4-anm.png)

## What it understands

The parser in `public/js/core/` runs on the phone, so it works offline. It is written for how ASHAs actually talk:

| She says | It records |
|---|---|
| बीपी **डेढ़ सौ बटा सौ** | BP 150/100 |
| **ऊपर वाला** 145, **नीचे वाला** 95 | BP 145/95 |
| बीपी **एक सौ साठ** बटा **एक सौ दस** | BP 160/110 |
| BP **one forty by ninety** (or "1:40 by 90", as speech engines write it) | BP 140/90 |
| **सेवंथ मंथ** (English heard by a Hindi recogniser) | 7th month |
| **32 हफ़्ते** की है | month 8 |
| एचबी **साढ़े छह** | Hb 6.5 |
| सूजन **नहीं** है / सिर दर्द नहीं, **पर** पैरों में सूजन है | negation stays in its clause |
| **खून की कमी** vs **खून आ रहा** | anaemia (recorded) vs bleeding (urgent) |
| **सुनिता** देवी / **Sunita** Devi | matched to सुनीता देवी on the line list; रीता देवी is *not* forced onto सरिता देवी |
| हाँ / जी / ठीक है **ना** / जी नहीं / मत भेजो | yes / yes / yes / no / no |

## Danger-sign rules and where they come from

`public/js/core/rules.js` is a referral aid, not a diagnosis. It flags what NHM training already teaches, and the server re-runs the same rules on every record it receives.

| Finding | Level | Says |
|---|---|---|
| BP 140 systolic or 90 diastolic or more | refer | आज ही PHC भेजिए |
| BP 160/110 or more, or high BP with headache / blurred vision / abdominal pain / breathlessness / face-hand swelling | urgent | अभी 108 बुलाइए, FRU ले जाइए |
| Bleeding, fits, unconsciousness | urgent | same |
| Hb below 7, fever, reduced baby movement, leaking water, face/hand swelling, headache, blurred vision | refer | आज ही PHC भेजिए |

Sources:
- NHSRC (2021), *Care During Pregnancy and Childbirth: Training Manual for CHO at AB-HWC*. BP thresholds p.20, symptoms to ask about p.17, severe anaemia p.27, bleeding p.31 and p.43, convulsions p.32 and p.44. [PDF](https://nhsrcindia.org/sites/default/files/2021-12/Care%20During%20Pregnancy%20and%20Childbirth%20Training%20Manual%20for%20CHO%20at%20AB-HWC.pdf)
- PMSMA (MoHFW): high-risk pregnancies are marked with a red sticker on the MCP card. [pmsma.mohfw.gov.in](https://pmsma.mohfw.gov.in/?p=1387)
- National Immunization Schedule (NHM) for the vaccine answer. [PDF](https://nhm.gov.in/New_Updates_2018/NHM_Components/Immunization/report/National_%20Immunization_Schedule.pdf)

## How it is built

```
 ASHA's phone (browser / PWA)                         Server (Node, zero dependencies)
 ┌──────────────────────────────────────┐            ┌───────────────────────────────┐
 │ mic → speech-to-text                 │  POST      │ validates every field again   │
 │   browser engine (free) or Sarvam ───┼──/api/stt─▶│ re-runs the danger rules      │
 │ parse.js: Hindi words → fields       │            │ stores visits + alerts (JSON) │
 │ read-back (speech) → "हाँ"            │  POST      │                               │
 │ rules.js: danger signs               ├─/api/visits▶│ SSE /api/events ──────────────┼──▶ ANM dashboard
 │ offline.js: save first, send later   ├─/api/alerts▶│ optional webhook (Slack etc.) │      (live, with "seen")
 └──────────────────────────────────────┘            └───────────────────────────────┘
```

- **No build step, no npm install.** `docker compose up` copies the files and runs `node server/server.js`. Nothing can break during install.
- **Same rules on both sides.** The phone uses `public/js/core/*` for instant answers offline, and the server imports the same files, so a tampered phone cannot hide a danger sign.
- **Hands-free.** After every question it speaks, the app listens on its own, because she is holding a baby or a BP cuff. It stops after two replies it cannot use, so a noisy room does not trap it in a loop.
- **Fonts bundled** (Mukta, Kalam; OFL), so the app looks right offline.

## Optional keys

All optional. Copy `.env.example` to `.env`, fill in what you have, and run `docker compose up` again.

| Variable | Adds | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Sarvam **Saaras v4** speech-to-text (better with Bhojpuri/Awadhi-accented Hindi; line-list names sent as key terms) and **Bulbul v3** voice | Browser speech recognition and the browser's Hindi voice. The STT and TTS endpoints answer `503 key_not_set`, and the phone switches to the browser engine. |
| `ALERT_WEBHOOK_URL` | Each alert is also posted to a Slack or Discord webhook | Alerts still reach the ANM dashboard live |

## Tests

```bash
npm test        # 37 tests: parser, danger rules, vaccines, the server booted with no keys,
                # and two server copies sharing one store, as on Vercel
```

GitHub Actions runs the tests and the exact judge check: a fresh clone with no `.env`, then `docker compose up`, port 3000 serving the app, and a high-BP visit raising an alert.

## Project layout

```
server/            server.js (HTTP + SSE), store.js (JSON file, or shared), kv.js (Upstash REST), providers.js (Sarvam, webhook), seed.js (demo village)
api/index.js       Vercel entry: the same handler as server.js      vercel.json  Vercel settings
public/index.html  ASHA phone app      public/anm.html  ANM dashboard      public/demo.html  side by side
public/js/core/    parse.js, numbers.js, text.js (Hindi understanding) · rules.js (danger signs) · speak.js · vaccines.js
public/js/         app.js (conversation) · voice.js (speech in/out) · offline.js (save first, sync later) · anm.js
test/              node:test suites
```

## Honest limits

- The browser speech engine needs internet. Offline, she can type, and saving works. On-device Hindi speech recognition is the next step.
- The demo data is one fictional village (रामपुर), one ASHA (रीना देवी) and one ANM (सुमन वर्मा). There is no login yet.
- Thresholds follow national training material. A district can change them in one file, and a clinician should review them before field use.

## License

MIT for the code. Mukta and Kalam fonts: SIL Open Font License 1.1 (see `public/fonts`).
