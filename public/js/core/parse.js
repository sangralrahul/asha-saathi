// Turns one spoken sentence into a visit record.
// "सुनीता देवी सातवां महीना बीपी 150 बटा 100 पैरों में सूजन"
//   → { name: सुनीता देवी (matched to her line list), month: 7, bp: 150/100, symptoms: [swelling_feet] }
// Runs on the phone (works offline) and on the server (re-checks every saved record).
import { norm, tokenize, similarity, skeleton } from './text.js';
import { numberize } from './numbers.js';

const set = (list) => new Set(list.split('|').map((w) => norm(w.trim())).filter(Boolean));

const BP_WORDS = set('बीपी|बी.पी|बीपि|bp|b.p|bipi|ब्लडप्रेशर|ब्लड|blood|प्रेशर|प्रैशर|pressure|रक्तचाप');
const BP_SEP = set('/|बटा|बट्टा|bata|by|बाय|बाई|बाइ|पर|over|ओवर|और|aur|and|upon');
const UPPER = set('ऊपर|उपर|ऊपरवाला|upar|uper|upper|systolic|सिस्टोलिक');
const LOWER = set('नीचे|निचे|नीचेवाला|neeche|niche|neechay|lower|diastolic|डायस्टोलिक');
const MONTH_WORDS = set('महीना|महीने|महिना|महिने|महीनों|माह|मास|month|months|mahina|mahine|maheena|mahina|मंथ|मन्थ|मंथ्स');
const WEEK_WORDS = set('हफ्ते|हफ्ता|हफ्तों|सप्ताह|week|weeks|hafte|hafta|वीक|वीक्स');
const MONTH_GLUE = set('वां|वा|वें|वे|वीं|th|का|की|के|चल|रहा|रही|हो|गया|गए|गई|में|mein');
const HB_WORDS = set('एचबी|एच.बी|hb|h.b|hgb|हीमोग्लोबिन|हिमोग्लोबिन|हेमोग्लोबिन|hemoglobin|haemoglobin');
const WEIGHT_WORDS = set('वजन|वज़न|weight|vajan|wajan|vazan|वेट');
const KG_WORDS = set('किलो|किलोग्राम|kg|kgs|kilo|kilogram|केजी');
const FIELD_GLUE = set('है|हैं|का|की|के|था|थी|आया|आई|आयी|आ|निकला|निकली|मापा|नापा|is|was|of|around|लगभग|करीब|ग्राम|gram|g|dl');
const NEG_STRONG = set('नहीं|नही|नहि|no|not|nahi|nahin|nhi|गलत|galat|wrong|मत|mat|cancel|कैंसल|stop|रुको|ruko|रहने');
const NEG_WEAK = set('ना|न|na|नो');
const YES_WORDS = set('हां|हा|हाँ|हांजी|जी|सही|ठीक|बिल्कुल|बिलकुल|yes|yeah|yep|haan|han|haa|ha|sahi|theek|thik|ok|okay|ओके|ओक|करो|कर|करें|भेजो|भेज|भेजें|भेजिए|सेव|save|send|confirm|यस|correct|right|done');
const VACCINE_WORDS = set('टीका|टीके|टीकों|टिका|टिके|टीकाकरण|vaccine|vaccines|vaccination|teeka|tika|teeke|tike|वैक्सीन|वैक्सिन');
const DUE_WORDS = set('हफ्ते|हफ्ता|सप्ताह|week|आज|कल|due|बाकी|baki|किस|किसका|किसके|किसकी|किन|कौन|कौनसे|kaun|kis|kiska|kiske|लगना|लगेगा|लगने|लगवाना|this|which|whose|list|लिस्ट');
const NAME_SKIP = set('इस|उस|this|that|किस|कौन|भी|तो|ही|बस|अच्छा|बच्चा|बच्चे|बच्ची|बच्चों|हलचल|सब|ठीक|कोई|दिक्कत|समस्या|problem|normal|नॉर्मल|सामान्य|बहुत|थोड़ा|थोडा|तेज|हल्का|लगातार|दिन|रोज|सुबह|शाम|रात|कल|परसों|उसको|उसे|इसको|वो|वह|यह|ये|रहा|रही|रहे|हुआ|हुई|हो|गर्भ|प्रेग्नेंट|डिलीवरी|delivery|आज|अभी|अब|मैं|मै|मैंने|हमने|मेरी|मेरा|ने|का|की|के|को|से|में|पर|है|हैं|था|थी|घर|गई|गयी|गया|गए|विजिट|visit|नाम|name|जी|दीदी|बहन|श्रीमती|मिसेज|mrs|smt|ji|the|i|went|to|house|home|today|patient|मरीज|महिला|औरत|गर्भवती|pregnant|wife|पत्नी|aaj|mai|maine|ghar|gayi|gai|ki|ka|ke|और|aur|and|हां|ok|उनका|उसका|इनका');

const ORDINALS = new Map();
[
  [1, 'पहला|पहले|पहली|first|1st|फर्स्ट|pehla|pahla'],
  [2, 'दूसरा|दूसरे|दूसरी|second|2nd|सेकंड|सेकेंड|dusra|doosra'],
  [3, 'तीसरा|तीसरे|तीसरी|third|3rd|थर्ड|teesra|tisra'],
  [4, 'चौथा|चौथे|चौथी|fourth|4th|फोर्थ|chautha|chotha'],
  [5, 'पांचवां|पांचवा|पांचवें|पांचवे|पांचवीं|पाचवां|पाचवा|पंचम|fifth|5th|फिफ्थ|panchva|panchvan|paanchvan'],
  [6, 'छठा|छठे|छठवां|छठवें|छठवा|छटा|sixth|6th|सिक्स्थ|chhatha|chhata|chatha'],
  [7, 'सातवां|सातवा|सातवें|सातवे|seventh|7th|सेवंथ|सेवेंथ|सेवन्थ|satvan|saatvan|satva|saatva|satwan'],
  [8, 'आठवां|आठवा|आठवें|आठवे|eighth|8th|एटथ|एथ|athvan|aathvan|athva|athwan'],
  [9, 'नौवां|नौवा|नौवें|नौवे|नवां|नवें|ninth|9th|नाइंथ|नाइन्थ|nauvan|nauva|navan'],
].forEach(([n, words]) => set(words).forEach((w) => ORDINALS.set(w, n)));

// Danger signs and other symptoms an ASHA reports. `near` lists words that must appear
// within 4 words for location-specific swelling. `not` lists words that cancel a match
// ("खून की कमी" is anaemia, not bleeding).
export const SYMPTOMS = [
  { code: 'bleeding', hi: 'खून आना', en: 'bleeding', phrases: 'खून आ|खून आना|खून आया|खून आ रहा|खून बह|खून जा|खून गिर|खून निकल|ब्लीडिंग|रक्तस्राव|bleeding|khoon aa|khun aa|khoon beh|spotting|स्पॉटिंग', not: 'कमी|जांच|जाँच|टेस्ट|test|चढ|kami' },
  { code: 'convulsions', hi: 'दौरे/झटके', en: 'fits/convulsions', phrases: 'झटके आ|झटके पड|झटका आ|झटके लग|दौरे पड|दौरा पड|दौरे आ|दौरा आ|मिर्गी|फिट्स|fits|convulsion|convulsions|seizure|jhatke|mirgi' },
  { code: 'unconscious', hi: 'बेहोशी', en: 'fainting/unconscious', phrases: 'बेहोश|बेहोशी|behosh|unconscious|fainted|fainting' },
  { code: 'headache', hi: 'सिर दर्द', en: 'headache', phrases: 'सिर दर्द|सिरदर्द|सर दर्द|सरदर्द|सिर में दर्द|सर में दर्द|सिर भारी|headache|head ache|sir dard|sar dard|हेडेक|हेडएक' },
  { code: 'blurred_vision', hi: 'धुंधला दिखना', en: 'blurred vision', phrases: 'धुंधला|धुंधली|धुंधलापन|धुंधले|dhundhla|dhundla|blurred|blurry|blur|ब्लर|आंखों के आगे अंधेरा|आंखों के सामने अंधेरा|साफ नहीं दिख|कम दिख' },
  { code: 'swelling_face_hands', hi: 'चेहरे/हाथों पर सूजन', en: 'swelling of face/hands', phrases: 'सूजन|सुजन|सूजा|सूजे|सूजी|swelling|swollen|sujan|soojan|स्वेलिंग', near: 'चेहरे|चेहरा|चेहरों|मुंह|मुह|हाथ|हाथों|हाथो|शरीर|बदन|आंख|आंखों|face|hand|hands|body|chehra|chehre|haath|haathon|फेस|हैंड|हैंड्स' },
  { code: 'swelling_feet', hi: 'पैरों में सूजन', en: 'swelling in feet', phrases: 'सूजन|सुजन|सूजा|सूजे|सूजी|swelling|swollen|sujan|soojan|स्वेलिंग', near: 'पैर|पैरों|पैरो|पांव|पाँव|पंजे|टखने|feet|foot|leg|legs|pair|pairon|pairo|पेर|फीट|लेग' },
  { code: 'swelling', hi: 'सूजन', en: 'swelling', phrases: 'सूजन|सुजन|सूजा|सूजे|सूजी|swelling|swollen|sujan|soojan|स्वेलिंग' },
  { code: 'reduced_fetal_movement', hi: 'बच्चे की हलचल कम', en: 'reduced baby movement', phrases: 'कम हिल|नहीं हिल|हिल नहीं|हिलना कम|हिलता नहीं|हिलती नहीं|हलचल कम|हलचल नहीं|कम हलचल|हरकत कम|हरकत नहीं|कम हरकत|movement kam|kam hil|nahi hil|reduced movement|less movement|not moving|no movement' },
  { code: 'water_leak', hi: 'पानी आना', en: 'leaking water', phrases: 'पानी आ|पानी गिर|पानी जा|पानी बह|पानी निकल|पानी की थैली|water leak|leaking|pani aa|paani aa', not: 'पी|पीना|पिया|पीया|पिला|पिलाया|कमी|पीती|पीने|पीओ' },
  { code: 'fever', hi: 'बुखार', en: 'fever', phrases: 'बुखार|ज्वर|bukhar|bukhaar|fever|फीवर' },
  { code: 'abdominal_pain', hi: 'पेट में तेज़ दर्द', en: 'abdominal pain', phrases: 'पेट में दर्द|पेट दर्द|पेट में पेन|stomach pain|abdominal pain|abdomen pain|pet dard|pet mein dard|पेट पेन' },
  { code: 'breathlessness', hi: 'सांस फूलना', en: 'breathlessness', phrases: 'सांस फूल|सांस लेने में|सांस की तकलीफ|सांस नहीं|सांस फूलना|saans phool|sans phool|breathless|breathing problem|short of breath' },
  { code: 'vomiting', hi: 'उल्टी', en: 'vomiting', phrases: 'उल्टी|उलटी|उल्टियां|vomiting|vomit|ulti|वोमिटिंग' },
  { code: 'dizziness', hi: 'चक्कर', en: 'dizziness', phrases: 'चक्कर|chakkar|dizzy|dizziness' },
  { code: 'anaemia_reported', hi: 'खून की कमी', en: 'reported anaemia', phrases: 'खून की कमी|khoon ki kami|anemia|anaemia|एनीमिया' },
].map((s) => ({
  ...s,
  phraseTokens: s.phrases.split('|').map((p) => tokenize(p)),
  nearSet: s.near ? set(s.near) : null,
  notSet: s.not ? set(s.not) : null,
}));

export const SYMPTOM_BY_CODE = Object.fromEntries(SYMPTOMS.map((s) => [s.code, s]));

/** Valid ranges for spoken readings. Outside these the app asks again instead of guessing. */
export const LIMITS = {
  sys: [60, 260],
  dia: [30, 160],
  month: [1, 10],
  weeks: [4, 42],
  hb: [3, 18],
  weight: [25, 150],
};
const inRange = (v, [lo, hi]) => typeof v === 'number' && v >= lo && v <= hi;

function prepare(text) {
  // Join split abbreviations the speech engine produces: "बी पी" → बीपी, "एच बी" → एचबी
  const joined = String(text ?? '')
    .replace(/ब्लड\s+प्रेशर/g, 'ब्लडप्रेशर')
    .replace(/बी\s*\.?\s*पी\b|बी\s*\.?\s*पी(?=\s|$)/g, 'बीपी')
    .replace(/\bb\s*\.?\s*p\b/gi, 'bp')
    .replace(/एच\s*\.?\s*बी(?=\s|$)/g, 'एचबी')
    .replace(/\bh\s*\.?\s*b\b/gi, 'hb');
  return numberize(tokenize(joined));
}

const isNum = (it) => it && it.t === 'num';
const isWord = (it, s) => it && it.t === 'w' && s.has(it.w);

/** Find the next number within `span` items after index i, skipping glue words. */
function nextNumber(items, i, span = 3, glue = FIELD_GLUE) {
  for (let k = i + 1; k < items.length && k <= i + span; k++) {
    if (isNum(items[k])) return k;
    if (items[k].t === 'w' && items[k].w === '|') return -1;
    if (items[k].t === 'w' && !glue.has(items[k].w)) return -1;
  }
  return -1;
}

function extractBP(items, used, expect) {
  const bpKeyIdx = items.map((it, i) => (isWord(it, BP_WORDS) ? i : -1)).filter((i) => i >= 0);
  const candidates = [];

  // "150 बटा 100", "150 / 100", "one forty by ninety"
  for (let i = 0; i + 2 < items.length; i++) {
    if (isNum(items[i]) && isWord(items[i + 1], BP_SEP) && isNum(items[i + 2])) {
      candidates.push({ sys: items[i].v, dia: items[i + 2].v, idx: [i, i + 2], at: i });
    }
  }
  // "ऊपर वाला 150, नीचे वाला 100"
  const up = items.findIndex((it) => isWord(it, UPPER));
  const low = items.findIndex((it) => isWord(it, LOWER));
  if (up >= 0 && low >= 0) {
    const glue = new Set([...FIELD_GLUE, norm('वाला'), norm('वाली'), 'wala', norm('का'), '|']);
    const s = nextNumber(items, up, 3, glue);
    const d = nextNumber(items, low, 3, glue);
    if (s > 0 && d > 0) candidates.push({ sys: items[s].v, dia: items[d].v, idx: [s, d], at: Math.min(up, low) });
  }
  // "बीपी 150 100" (no separator) only right after the BP word, or when we asked for BP
  const adjacentOk = (i) => bpKeyIdx.some((k) => i > k && i - k <= 2) || expect === 'bp';
  for (let i = 0; i + 1 < items.length; i++) {
    if (isNum(items[i]) && isNum(items[i + 1]) && adjacentOk(i)) {
      candidates.push({ sys: items[i].v, dia: items[i + 1].v, idx: [i, i + 1], at: i });
    }
  }
  if (!candidates.length) {
    // BP word with only one number after it → we know BP was meant but half of it is missing
    for (const k of bpKeyIdx) {
      const n = nextNumber(items, k, 3);
      if (n > 0 && !used.has(n)) {
        used.add(n);
        return { partial: items[n].v };
      }
    }
    return bpKeyIdx.length && expect !== 'bp' ? { mentioned: true } : null;
  }
  // Prefer the pair closest after a BP word; else the first pair.
  const score = (c) => {
    const before = bpKeyIdx.filter((k) => k <= c.at);
    return before.length ? c.at - Math.max(...before) : 100 + c.at;
  };
  candidates.sort((a, b) => score(a) - score(b));
  const best = candidates[0];
  const hasContext = bpKeyIdx.length > 0 || expect === 'bp' || up >= 0;
  const looksLikeBp = inRange(best.sys, LIMITS.sys) && inRange(best.dia, LIMITS.dia) && best.sys > best.dia;
  if (!hasContext && !looksLikeBp) return null; // "2 बटा 3" with no BP word is not a BP
  best.idx.forEach((i) => used.add(i));
  if (!looksLikeBp) return { invalid: { sys: best.sys, dia: best.dia } };
  return { sys: best.sys, dia: best.dia };
}

function extractMonth(items, used, expect) {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.t === 'w' && ORDINALS.has(it.w)) {
      const around = [items[i + 1], items[i + 2], items[i - 1]];
      if (around.some((x) => isWord(x, MONTH_WORDS))) return { value: ORDINALS.get(it.w) };
    }
    if (isNum(it) && !used.has(i)) {
      for (let k = i + 1; k <= i + 3 && k < items.length; k++) {
        if (isWord(items[k], MONTH_WORDS)) {
          used.add(i);
          return inRange(it.v, LIMITS.month) ? { value: it.v } : { invalid: it.v };
        }
        if (isWord(items[k], WEEK_WORDS)) {
          used.add(i);
          if (!inRange(it.v, LIMITS.weeks)) return { invalid: it.v, unit: 'weeks' };
          return { value: Math.min(10, Math.max(1, Math.ceil(it.v / 4.345))), weeks: it.v };
        }
        if (!isWord(items[k], MONTH_GLUE)) break;
      }
    }
    if (isWord(it, MONTH_WORDS)) {
      const n = nextNumber(items, i, 2);
      if (n > 0 && !used.has(n)) {
        used.add(n);
        return inRange(items[n].v, LIMITS.month) ? { value: items[n].v } : { invalid: items[n].v };
      }
    }
  }
  if (expect === 'month') {
    const ord = items.find((x) => x.t === 'w' && ORDINALS.has(x.w));
    if (ord) return { value: ORDINALS.get(ord.w) };
    const n = items.findIndex((x, i) => isNum(x) && !used.has(i));
    if (n >= 0) {
      used.add(n);
      return inRange(items[n].v, LIMITS.month) ? { value: items[n].v } : { invalid: items[n].v };
    }
  }
  return null;
}

function extractKeyed(items, used, keys, limits, expectKey, expect) {
  for (let i = 0; i < items.length; i++) {
    if (isWord(items[i], keys)) {
      const n = nextNumber(items, i, 3);
      if (n > 0 && !used.has(n)) {
        used.add(n);
        return inRange(items[n].v, limits) ? { value: items[n].v } : { invalid: items[n].v };
      }
      return { mentioned: true };
    }
  }
  if (expect === expectKey) {
    const n = items.findIndex((x, i) => isNum(x) && !used.has(i));
    if (n >= 0) {
      used.add(n);
      return inRange(items[n].v, limits) ? { value: items[n].v } : { invalid: items[n].v };
    }
  }
  return null;
}

function extractWeight(items, used, expect) {
  const keyed = extractKeyed(items, used, WEIGHT_WORDS, LIMITS.weight, 'weight', expect);
  if (keyed && !keyed.mentioned) return keyed;
  for (let i = 0; i + 1 < items.length; i++) {
    if (isNum(items[i]) && !used.has(i) && isWord(items[i + 1], KG_WORDS)) {
      used.add(i);
      return inRange(items[i].v, LIMITS.weight) ? { value: items[i].v } : { invalid: items[i].v };
    }
  }
  return null;
}

/** Match a phrase in order, allowing `slack` extra words between its words. */
function findPhrase(words, phrase, from = 0, slack = 1) {
  for (let i = from; i < words.length; i++) {
    if (!wordMatches(words[i], phrase[0], phrase.length === 1)) continue;
    let k = i;
    let ok = true;
    for (let p = 1; p < phrase.length; p++) {
      let found = -1;
      for (let j = k + 1; j <= k + 1 + slack && j < words.length; j++) {
        if (words[j] === '|') break;
        if (wordMatches(words[j], phrase[p], p === phrase.length - 1)) { found = j; break; }
      }
      if (found < 0) { ok = false; break; }
      k = found;
    }
    if (ok) return [i, k];
  }
  return null;
}
// The last word of a phrase is usually a verb stem, so it may carry an ending:
// "आ" covers आया/आई/आ रहा, "हिल" covers हिलता/हिलना. Other words must match exactly,
// so "कम" never matches "कमी" (anaemia) and "बह" never matches "बहुत".
const STEM_ENDINGS = ['', 'ा', 'ी', 'े', 'ें', 'ो', 'ता', 'ती', 'ते', 'ना', 'नी', 'ने', 'कर', 'या', 'ई', 'यी', 'ए', 'ये', 'यें'];
function wordMatches(word, target, isLast) {
  if (word === target) return true;
  if (!/[\u0900-\u097f]/.test(target)) return word === `${target}s`;
  if (!isLast) return false;
  if (target.length <= 2) return STEM_ENDINGS.some((e) => word === target + e);
  return word.startsWith(target) && word.length - target.length <= 3;
}

const CLAUSE_BREAK = set('और|aur|and|पर|लेकिन|but|मगर|तथा');
function isNegated(words, start, end, phrase) {
  if (phrase.some((p) => NEG_STRONG.has(p) || NEG_WEAK.has(p))) return false; // "हिल नहीं रहा" is itself the symptom
  for (let j = end + 1; j <= end + 3 && j < words.length; j++) {
    const w = words[j];
    if (w === '|' || w === '#' || CLAUSE_BREAK.has(w)) break;
    if (NEG_STRONG.has(w) || NEG_WEAK.has(w)) return true;
  }
  return ['no', 'नो', 'बिना', 'without'].includes(words[start - 1]);
}

function extractSymptoms(items) {
  const words = items.map((it) => (it.t === 'w' ? it.w : '#'));
  const found = new Map();
  const negated = new Set();
  const claimed = new Set(); // word positions already explained by a more specific symptom
  for (const s of SYMPTOMS) {
    for (const phrase of s.phraseTokens) {
      let from = 0;
      for (;;) {
        const hit = findPhrase(words, phrase, from, s.code === 'bleeding' || s.code === 'water_leak' ? 1 : 2);
        if (!hit) break;
        const [a, b] = hit;
        from = a + 1;
        const window = words.slice(Math.max(0, a - 4), b + 5);
        if (s.notSet && words.slice(a, b + 3).some((w) => s.notSet.has(w))) continue;
        if (s.nearSet && !window.some((w) => s.nearSet.has(w))) continue;
        if (claimed.has(a)) continue; // generic "सूजन" already claimed by a located swelling
        if (isNegated(words, a, b, phrase)) { negated.add(s.code); claimed.add(a); continue; }
        found.set(s.code, true);
        for (let p = a; p <= b; p++) claimed.add(p);
      }
    }
  }
  // A located swelling makes the generic one redundant.
  if (found.has('swelling_feet') || found.has('swelling_face_hands')) found.delete('swelling');
  if (negated.has('swelling_feet') || negated.has('swelling_face_hands')) negated.delete('swelling');
  return { symptoms: [...found.keys()], negated: [...negated] };
}

/** Find the woman in the ASHA's line list whose name was spoken. */
export function matchBeneficiary(items, beneficiaries = []) {
  const words = items.filter((it) => it.t === 'w' && it.w !== '|').map((it) => it.w);
  let best = null;
  let second = 0;
  for (const b of beneficiaries) {
    let score = 0;
    for (const form of [b.name?.hi, b.name?.en].filter(Boolean)) {
      const nameTokens = tokenize(form);
      const full = skeleton(form);
      const first = skeleton(nameTokens[0]);
      for (const n of [nameTokens.length, 1]) {
        for (let i = 0; i + n <= words.length; i++) {
          const win = words.slice(i, i + n);
          const firstSim = similarity(skeleton(win[0]), first);
          if (firstSim < 0.85) continue; // रीता must not match गीता or सरिता
          const sim = n === nameTokens.length ? similarity(skeleton(win.join(' ')), full) : firstSim * 0.92;
          score = Math.max(score, sim);
        }
      }
    }
    if (!best || score > best.score) {
      second = best ? best.score : 0;
      best = { beneficiary: b, score };
    } else if (score > second) second = score;
  }
  if (best && best.score >= 0.85 && best.score - second >= 0.04) return best;
  return null;
}

const KEYWORD_SETS = [BP_WORDS, BP_SEP, UPPER, LOWER, MONTH_WORDS, WEEK_WORDS, HB_WORDS, WEIGHT_WORDS, KG_WORDS, VACCINE_WORDS, NEG_STRONG, NEG_WEAK, YES_WORDS];
function isKeyword(w) {
  if (ORDINALS.has(w)) return true;
  if (KEYWORD_SETS.some((s) => s.has(w))) return true;
  return SYMPTOMS.some((s) => s.phraseTokens.some((p) => p.includes(w)) || s.nearSet?.has(w));
}

/** Name when the woman is not on the line list: the first run of plain words. */
function guessSpokenName(items, expect) {
  const words = items.map((it) => (it.t === 'w' ? it.w : null));
  const plain = (w) => w && w !== '|' && !isKeyword(w) && !NAME_SKIP.has(w);
  // Collect up to 3 plain words starting at `start`. Leading filler ("आज मैं") is skipped,
  // but a keyword, number or comma before any name word means there is no name here.
  const collect = (start, dir = 1) => {
    const out = [];
    for (let i = start; i >= 0 && i < words.length && out.length < 3; i += dir) {
      const w = words[i];
      if (plain(w)) { out.push(w); continue; }
      if (out.length) break;
      if (w && NAME_SKIP.has(w)) continue;
      break;
    }
    return dir === 1 ? out : out.reverse();
  };
  // "नाम सुनीता देवी"
  const nameIdx = words.findIndex((w) => w === norm('नाम') || w === 'name');
  if (nameIdx >= 0) {
    const n = collect(nameIdx + 1);
    if (n.length) return n;
  }
  // "सुनीता देवी के घर गई"
  const gharIdx = words.findIndex((w, i) => w === norm('घर') && words[i - 1] === norm('के'));
  if (gharIdx > 1) {
    const n = collect(gharIdx - 2, -1);
    if (n.length) return n;
  }
  const lead = collect(0);
  if (lead.length) return lead;
  if (expect === 'name') {
    const any = words.filter(plain).slice(0, 3);
    if (any.length) return any;
  }
  return null;
}

/** Restore the speaker's own spelling (with matras) for a name we found in normalised form. */
function originalSpelling(raw, normWords) {
  const rawWords = String(raw).replace(/[,।!?.]/g, ' ').split(/\s+/).filter(Boolean);
  const out = [];
  for (const w of normWords) {
    const hit = rawWords.find((r) => norm(r) === w);
    out.push(hit || w);
  }
  return out.join(' ');
}

export function detectYesNo(text) {
  const words = tokenize(text);
  const strongNo = words.some((w) => NEG_STRONG.has(w));
  const yes = words.some((w) => YES_WORDS.has(w));
  const weakNo = words.some((w) => NEG_WEAK.has(w));
  if (strongNo) return 'no';
  if (yes) return 'yes'; // "ठीक है ना" — the trailing ना is a question tag, not a no
  if (weakNo) return 'no';
  return null;
}

/**
 * Parse one utterance.
 * ctx.beneficiaries — the ASHA's line list; ctx.expect — the field we just asked for.
 */
export function parseUtterance(text, ctx = {}) {
  const { beneficiaries = [], expect = null } = ctx;
  const items = prepare(text);
  const words = items.filter((x) => x.t === 'w').map((x) => x.w);
  const used = new Set();

  const wantsVaccines = words.some((w) => VACCINE_WORDS.has(w)) && (words.some((w) => DUE_WORDS.has(w)) || /\?/.test(text));
  const fields = {};

  const bp = extractBP(items, used, expect);
  if (bp) fields.bp = bp;
  const month = extractMonth(items, used, expect);
  if (month) fields.month = month;
  const hb = extractKeyed(items, used, HB_WORDS, LIMITS.hb, 'hb', expect);
  if (hb) fields.hb = hb;
  const weight = extractWeight(items, used, expect);
  if (weight) fields.weight = weight;

  const match = matchBeneficiary(items, beneficiaries);
  if (match) {
    fields.name = { text: match.beneficiary.name.hi, en: match.beneficiary.name.en, beneficiaryId: match.beneficiary.id, source: 'line_list', score: Number(match.score.toFixed(2)) };
  } else {
    const spoken = guessSpokenName(items, expect);
    if (spoken) fields.name = { text: originalSpelling(text, spoken), source: 'spoken' };
  }

  const { symptoms, negated } = extractSymptoms(items);
  const stray = items.filter((it, i) => isNum(it) && !used.has(i) && it.v >= 30).map((it) => it.v);

  const hasData = Boolean(fields.bp || fields.month || fields.hb || fields.weight || symptoms.length || negated.length);
  return {
    raw: String(text ?? ''),
    intent: wantsVaccines && !hasData ? 'vaccines' : hasData || fields.name ? 'visit' : 'unknown',
    fields,
    symptoms,
    negated,
    stray,
    yesNo: detectYesNo(text),
    hasData,
  };
}

/** What still needs asking before this visit can be read back. Most urgent first. */
export function problemsOf(draft) {
  const out = [];
  if (!draft.name?.text) out.push({ field: 'name' });
  if (draft.bp?.invalid) out.push({ field: 'bp', kind: 'invalid', value: draft.bp.invalid });
  else if (draft.bp?.partial !== undefined) out.push({ field: 'bp', kind: 'partial', value: draft.bp.partial });
  else if (draft.bp?.mentioned) out.push({ field: 'bp', kind: 'missing' });
  if (draft.month?.invalid !== undefined) out.push({ field: 'month', kind: 'invalid', value: draft.month.invalid, unit: draft.month.unit });
  if (draft.hb?.invalid !== undefined) out.push({ field: 'hb', kind: 'invalid', value: draft.hb.invalid });
  else if (draft.hb?.mentioned) out.push({ field: 'hb', kind: 'missing' });
  if (draft.weight?.invalid !== undefined) out.push({ field: 'weight', kind: 'invalid', value: draft.weight.invalid });
  if (draft.stray?.length) out.push({ field: 'stray', value: draft.stray });
  return out;
}

/** Apply a parsed utterance on top of the current draft (used for corrections too). */
export function mergeDraft(draft, parsed, { replaceName = false } = {}) {
  const next = structuredCloneSafe(draft || {});
  const f = parsed.fields || {};
  if (f.name && (replaceName || !next.name?.text || f.name.source === 'line_list')) next.name = f.name;
  for (const key of ['bp', 'month', 'hb', 'weight']) if (f[key] && !f[key].mentioned) next[key] = f[key];
  for (const key of ['bp', 'hb']) if (f[key]?.mentioned && !next[key]) next[key] = f[key];
  const symptoms = new Set(next.symptoms || []);
  for (const s of parsed.symptoms || []) symptoms.add(s);
  for (const s of parsed.negated || []) {
    symptoms.delete(s);
    if (s === 'swelling') { symptoms.delete('swelling_feet'); symptoms.delete('swelling_face_hands'); }
  }
  if (symptoms.has('swelling_feet') || symptoms.has('swelling_face_hands')) symptoms.delete('swelling');
  next.symptoms = [...symptoms];
  next.stray = parsed.stray || [];
  next.transcripts = [...(next.transcripts || []), parsed.raw].filter(Boolean);
  return next;
}

function structuredCloneSafe(o) {
  return JSON.parse(JSON.stringify(o));
}
