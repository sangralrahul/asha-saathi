// What the app says back, in Hindi and English. Kept short: she hears it while
// holding a baby or a BP cuff, so every sentence must be one breath long.
import { ordinalHi, ordinalEn } from './numbers.js';
import { SYMPTOM_BY_CODE } from './parse.js';

export function summaryParts(draft) {
  const hi = [];
  const en = [];
  if (draft.name?.text) {
    hi.push(draft.name.text);
    en.push(draft.name.en || draft.name.text);
  }
  if (draft.month?.value) {
    hi.push(`${ordinalHi(draft.month.value)} महीना`);
    en.push(`${ordinalEn(draft.month.value)} month`);
  }
  if (draft.bp?.sys) {
    hi.push(`बीपी ${draft.bp.sys} बटा ${draft.bp.dia}`);
    en.push(`BP ${draft.bp.sys} by ${draft.bp.dia}`);
  }
  if (draft.hb?.value) {
    hi.push(`एचबी ${draft.hb.value}`);
    en.push(`Hb ${draft.hb.value}`);
  }
  if (draft.weight?.value) {
    hi.push(`वज़न ${draft.weight.value} किलो`);
    en.push(`weight ${draft.weight.value} kg`);
  }
  for (const code of draft.symptoms || []) {
    hi.push(SYMPTOM_BY_CODE[code]?.hi || code);
    en.push(SYMPTOM_BY_CODE[code]?.en || code);
  }
  return { hi, en };
}

export function readback(draft) {
  const { hi, en } = summaryParts(draft);
  return { hi: `${hi.join(', ')}। सही है?`, en: `${en.join(', ')}. Is that right?` };
}

export function question(problem) {
  const v = problem.value;
  switch (problem.field) {
    case 'name':
      return { hi: 'महिला का नाम बताइए।', en: "What is the woman's name?" };
    case 'bp':
      if (problem.kind === 'invalid') {
        return { hi: `बीपी ${v.sys} बटा ${v.dia} सही नहीं लग रहा। ऊपर वाला और नीचे वाला नंबर फिर से बोलिए।`, en: `BP ${v.sys}/${v.dia} doesn't look right. Say the top and bottom numbers again.` };
      }
      if (problem.kind === 'partial') {
        return { hi: `बीपी का एक ही नंबर ${v} सुना। ऊपर और नीचे, दोनों नंबर बोलिए।`, en: `I heard only one BP number (${v}). Say both numbers.` };
      }
      return { hi: 'बीपी के दोनों नंबर बोलिए, जैसे 120 बटा 80।', en: 'Say both BP numbers, like 120 by 80.' };
    case 'month':
      return problem.unit === 'weeks'
        ? { hi: `${v} हफ़्ते सही नहीं लग रहे। कौन सा महीना चल रहा है?`, en: `${v} weeks doesn't look right. Which month is she in?` }
        : { hi: `${v} महीना सही नहीं लग रहा। कौन सा महीना चल रहा है?`, en: `Month ${v} doesn't look right. Which month is she in?` };
    case 'hb':
      return problem.kind === 'invalid'
        ? { hi: `एचबी ${v} सही नहीं लग रहा। फिर से बोलिए।`, en: `Hb ${v} doesn't look right. Say it again.` }
        : { hi: 'एचबी कितना है?', en: 'What is the Hb?' };
    case 'weight':
      return { hi: `वज़न ${v} किलो सही नहीं लग रहा। फिर से बोलिए।`, en: `Weight ${v} kg doesn't look right. Say it again.` };
    case 'stray':
      return { hi: `${v.join(' और ')} — ये नंबर किसके हैं? बीपी हो तो ऐसे बोलिए: बीपी 120 बटा 80।`, en: `What are ${v.join(' and ')} for? For BP, say: BP 120 by 80.` };
    default:
      return { hi: 'फिर से बोलिए।', en: 'Please say that again.' };
  }
}

export const SAY = {
  idle: { hi: 'बोलिए — नाम, महीना, बीपी और जो दिक्कत हो।', en: 'Say the name, month, BP and any problem.' },
  listening: { hi: 'सुन रही हूँ…', en: 'Listening…' },
  unclear: { hi: 'आवाज़ साफ़ नहीं आई। फिर से बोलिए।', en: "I couldn't hear that clearly. Please say it again." },
  noData: { hi: 'समझ नहीं आया। नाम, महीना और बीपी बोलिए।', en: "I didn't get that. Say the name, month and BP." },
  yesOrNo: { hi: 'हाँ या नहीं बोलिए।', en: 'Please say yes or no.' },
  whatChange: { hi: 'क्या बदलना है? सही बात बोलिए।', en: 'What should I change? Say the correct detail.' },
  saved: { hi: 'सेव हो गया।', en: 'Saved.' },
  savedOffline: { hi: 'फ़ोन में सेव हो गया। नेट आते ही भेज दूँगी।', en: 'Saved on the phone. I will send it when the internet is back.' },
  askAlert: { hi: 'क्या ANM दीदी को अलर्ट भेजूँ?', en: 'Shall I alert the ANM?' },
  alertSent: { hi: 'ANM दीदी को अलर्ट भेज दिया।', en: 'Alert sent to the ANM.' },
  alertQueued: { hi: 'अलर्ट फ़ोन में रखा है, नेट आते ही जाएगा। तब तक ANM दीदी को फ़ोन कर लीजिए।', en: 'The alert is stored on the phone and will go when the internet is back. Call the ANM meanwhile.' },
  alertSkipped: { hi: 'ठीक है, अलर्ट नहीं भेजा।', en: 'OK, no alert sent.' },
  cancelled: { hi: 'ठीक है, यह विज़िट छोड़ दिया।', en: 'OK, this visit was discarded.' },
};
