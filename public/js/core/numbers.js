// Spoken numbers → digits.
// Hindi has a separate word for every number up to 100 (इक्कीस, बाईस, … निन्यानवे),
// people say "डेढ़ सौ" for 150, and English speakers say "one forty" for 140.
// All of these must become the same number before the BP rules look at them.
import { norm } from './text.js';

// value: spellings (Devanagari, romanised Hindi). Spellings are folded with norm() at load.
const HINDI = {
  0: 'शून्य|shunya|zero', 1: 'एक|ek', 2: 'दो', 3: 'तीन|teen', 4: 'चार|char|chaar', 5: 'पांच|पाँच|panch|paanch',
  6: 'छह|छः|छे|छ|chhah|chhe|cheh', 7: 'सात|saat', 8: 'आठ|aath', 9: 'नौ|nau', 10: 'दस|das',
  11: 'ग्यारह|gyarah', 12: 'बारह|barah', 13: 'तेरह|terah', 14: 'चौदह|chaudah', 15: 'पंद्रह|पन्द्रह|pandrah',
  16: 'सोलह|solah', 17: 'सत्रह|satrah', 18: 'अठारह|atharah', 19: 'उन्नीस|unnis', 20: 'बीस|bees',
  21: 'इक्कीस', 22: 'बाईस|बाइस', 23: 'तेईस|तेइस', 24: 'चौबीस', 25: 'पच्चीस|पचीस', 26: 'छब्बीस',
  27: 'सत्ताईस|सत्ताइस', 28: 'अट्ठाईस|अट्ठाइस|अठ्ठाईस|अठाईस', 29: 'उनतीस|उन्तीस', 30: 'तीस|tees',
  31: 'इकतीस|इकत्तीस', 32: 'बत्तीस', 33: 'तैंतीस|तेंतीस|तैतीस', 34: 'चौंतीस|चौतीस', 35: 'पैंतीस|पैतीस',
  36: 'छत्तीस', 37: 'सैंतीस|सैतीस', 38: 'अड़तीस|अडतीस', 39: 'उनतालीस|उनचालीस', 40: 'चालीस|chalis|chaalis',
  41: 'इकतालीस', 42: 'बयालीस', 43: 'तैंतालीस|तेतालीस|तैतालीस', 44: 'चवालीस|चौवालीस', 45: 'पैंतालीस|पैतालीस',
  46: 'छियालीस', 47: 'सैंतालीस|सैतालीस', 48: 'अड़तालीस|अडतालीस', 49: 'उनचास', 50: 'पचास|pachas|pachaas',
  51: 'इक्यावन', 52: 'बावन', 53: 'तिरेपन|तिरपन', 54: 'चौवन|चव्वन', 55: 'पचपन', 56: 'छप्पन', 57: 'सत्तावन',
  58: 'अट्ठावन|अठावन', 59: 'उनसठ', 60: 'साठ', 61: 'इकसठ', 62: 'बासठ', 63: 'तिरसठ', 64: 'चौंसठ|चौसठ',
  65: 'पैंसठ|पैसठ', 66: 'छियासठ', 67: 'सड़सठ|सरसठ', 68: 'अड़सठ', 69: 'उनहत्तर', 70: 'सत्तर|sattar',
  71: 'इकहत्तर', 72: 'बहत्तर', 73: 'तिहत्तर', 74: 'चौहत्तर', 75: 'पचहत्तर', 76: 'छिहत्तर', 77: 'सतहत्तर',
  78: 'अठहत्तर', 79: 'उन्यासी|उनासी', 80: 'अस्सी|assi', 81: 'इक्यासी', 82: 'बयासी', 83: 'तिरासी', 84: 'चौरासी',
  85: 'पचासी', 86: 'छियासी', 87: 'सत्तासी', 88: 'अट्ठासी|अठासी', 89: 'नवासी', 90: 'नब्बे|nabbe',
  91: 'इक्यानवे|इक्यानबे', 92: 'बानवे|बानबे', 93: 'तिरानवे|तिरानबे', 94: 'चौरानवे|चौरानबे',
  95: 'पंचानवे|पंचानबे|पिचानवे', 96: 'छियानवे|छियानबे', 97: 'सत्तानवे|सत्तानबे', 98: 'अट्ठानवे|अट्ठानबे|अठानवे',
  99: 'निन्यानवे|निन्यानबे',
};

// English number words, in Latin and as Hindi speech engines transliterate them ("वन फोर्टी").
const ENGLISH = {
  1: 'one|वन', 2: 'two|टू', 3: 'three|थ्री', 4: 'four|फोर', 5: 'five|फाइव', 6: 'six|सिक्स', 7: 'seven|सेवन',
  8: 'eight|एट', 9: 'nine|नाइन', 10: 'ten|टेन', 11: 'eleven|इलेवन', 12: 'twelve|ट्वेल्व', 13: 'thirteen',
  14: 'fourteen', 15: 'fifteen', 16: 'sixteen', 17: 'seventeen', 18: 'eighteen', 19: 'nineteen',
  20: 'twenty|ट्वेंटी', 30: 'thirty|थर्टी', 40: 'forty|fourty|फोर्टी', 50: 'fifty|फिफ्टी', 60: 'sixty|सिक्सटी',
  70: 'seventy|सेवंटी|सेवेंटी', 80: 'eighty|एटी|ऐटी', 90: 'ninety|नाइंटी|नाइनटी',
};

const HUNDRED = new Set(['सौ', 'sau', 'hundred', 'हंड्रेड', 'हन्ड्रेड'].map(norm));
const THOUSAND = new Set(['हजार', 'हज़ार', 'hazar', 'hazaar', 'thousand'].map(norm));
const POINT = new Set(['point', 'पॉइंट', 'प्वाइंट', 'पाइंट', 'दशमलव'].map(norm));

// डेढ़ सौ = 150, ढाई सौ = 250, सवा सौ = 125, साढ़े तीन सौ = 350, पौने दो सौ = 175, साढ़े आठ = 8.5
const FRACTION = new Map([
  ['डेढ़', { mul: 1.5 }], ['डेढ', { mul: 1.5 }], ['dedh', { mul: 1.5 }], ['derh', { mul: 1.5 }],
  ['ढाई', { mul: 2.5 }], ['dhai', { mul: 2.5 }], ['adhai', { mul: 2.5 }],
  ['सवा', { add: 0.25 }], ['sawa', { add: 0.25 }], ['sava', { add: 0.25 }],
  ['साढ़े', { add: 0.5 }], ['साढे', { add: 0.5 }], ['sadhe', { add: 0.5 }], ['saadhe', { add: 0.5 }],
  ['पौने', { sub: 0.25 }], ['paune', { sub: 0.25 }], ['pone', { sub: 0.25 }],
].map(([k, v]) => [norm(k), v]));

const WORD_VALUE = new Map();
const ENGLISH_WORD = new Set();
for (const [table, isEnglish] of [[HINDI, false], [ENGLISH, true]]) {
  for (const [value, spellings] of Object.entries(table)) {
    for (const spelling of spellings.split('|')) {
      const key = norm(spelling);
      if (!WORD_VALUE.has(key)) WORD_VALUE.set(key, Number(value));
      if (isEnglish) ENGLISH_WORD.add(key);
    }
  }
}

function plainValue(token) {
  if (/^\d+(\.\d+)?$/.test(token)) return Number(token);
  return WORD_VALUE.has(token) ? WORD_VALUE.get(token) : null;
}

export function isNumberToken(token) {
  return plainValue(token) !== null || HUNDRED.has(token) || THOUSAND.has(token) || FRACTION.has(token);
}

/** Read one number starting at tokens[i]. Returns { value, end } or null. */
function readNumber(tokens, i) {
  let total = 0; // completed thousands / hundreds
  let cur = null; // pending value below 100
  let frac = null; // pending डेढ़ / सवा / साढ़े / पौने
  let usedScale = false;
  let j = i;
  let lastWasEnglish = false;

  while (j < tokens.length) {
    const t = tokens[j];

    if (FRACTION.has(t)) {
      if (cur !== null || frac) break; // a fraction word starts a new number
      frac = FRACTION.get(t);
      j++;
      continue;
    }

    if (HUNDRED.has(t) || THOUSAND.has(t)) {
      const scale = HUNDRED.has(t) ? 100 : 1000;
      if (scale === 100 && cur !== null && cur >= 100) break;
      let base = cur ?? 1;
      if (frac?.mul && cur === null) base = frac.mul;
      else if (frac?.add !== undefined) base = (cur ?? 1) + frac.add;
      else if (frac?.sub !== undefined) base = (cur ?? 1) - frac.sub;
      total += Math.round(base * scale);
      cur = null;
      frac = null;
      usedScale = true;
      lastWasEnglish = false;
      j++;
      continue;
    }

    if (POINT.has(t) && cur !== null && j + 1 < tokens.length) {
      const next = plainValue(tokens[j + 1]);
      if (next !== null && Number.isInteger(next) && next < 100) {
        cur = Number(`${cur}.${next}`);
        j += 2;
        continue;
      }
      break;
    }

    const v = plainValue(t);
    if (v === null) break;
    const isEnglish = ENGLISH_WORD.has(t);

    if (cur === null) {
      if (usedScale && v >= 100) break; // "सौ 120" is two numbers
      if (frac && !frac.mul) {
        // साढ़े आठ = 8.5, पौने आठ = 7.75, सवा आठ = 8.25 (scale may still follow)
        cur = frac.add !== undefined ? v + frac.add : v - frac.sub;
        const peek = tokens[j + 1];
        if (peek && (HUNDRED.has(peek) || THOUSAND.has(peek))) {
          // undo: let the scale branch apply the fraction to the base digit
          cur = v;
          j++;
          lastWasEnglish = isEnglish;
          continue;
        }
        frac = null;
        j++;
        lastWasEnglish = isEnglish;
        continue;
      }
      cur = v;
      lastWasEnglish = isEnglish;
      j++;
      continue;
    }

    // Two plain values in a row.
    if (lastWasEnglish && isEnglish && !usedScale) {
      // "one forty" → 140, "one ten" → 110 (how people read BP in English)
      if (cur >= 1 && cur <= 2 && v >= 10 && v < 100) { cur = cur * 100 + v; j++; lastWasEnglish = false; break; }
      // "twenty five" → 25
      if (cur >= 20 && cur < 100 && cur % 10 === 0 && v >= 1 && v <= 9) { cur += v; j++; continue; }
    }
    break; // otherwise they are separate numbers: "150 100"
  }

  if (j === i) return null;
  if (frac?.mul && cur === null && total === 0) cur = frac.mul; // "डेढ़" alone
  const value = total + (cur ?? 0);
  if (value === 0 && cur === null && total === 0) return null;
  return { value, end: j };
}

/**
 * Replace every spoken number in a token list with a { t: 'num', v } item.
 * Words stay as { t: 'w', w }.
 */
export function numberize(tokens) {
  const out = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (isNumberToken(t)) {
      const read = readNumber(tokens, i);
      if (read) {
        out.push({ t: 'num', v: read.value, raw: tokens.slice(i, read.end).join(' ') });
        i = read.end;
        continue;
      }
    }
    out.push({ t: 'w', w: t });
    i++;
  }
  return out;
}

const ORDINALS_HI = ['', 'पहला', 'दूसरा', 'तीसरा', 'चौथा', 'पांचवां', 'छठा', 'सातवां', 'आठवां', 'नौवां', 'दसवां'];
export function ordinalHi(n) {
  return ORDINALS_HI[n] || `${n}वां`;
}
export function ordinalEn(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
