// Text helpers shared by the phone app (browser) and the server (Node).
// Speech engines return Hindi in many shapes: "हाँ" or "हां", "ज़्यादा" or "ज्यादा",
// "१५०" or "150", "BP" or "बीपी". Everything is folded to one form before parsing.

const DEV_DIGITS = '०१२३४५६७८९';

/** Fold a string to the form every lookup table in /core uses. */
export function norm(input) {
  return String(input ?? '')
    .normalize('NFC') // nukta letters (ज़, ड़) decompose to letter + U+093C under NFC
    .replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)))
    .replace(/़/g, '') // drop nukta: ज़ → ज, ड़ → ड, फ़ → फ
    .replace(/ँ/g, 'ं') // chandrabindu → anusvara: हाँ → हां
    .replace(/‌|‍/g, '') // zero-width joiners some keyboards insert
    .toLowerCase();
}

/**
 * Split a sentence into tokens. Commas and full stops become a "|" token so that
 * a "नहीं" after a comma is not read as negating the symptom before it.
 */
export function tokenize(input) {
  let s = norm(input);
  s = s.replace(/\b(\d{1,2}):(\d{2})\b/g, '$1$2'); // "1:40" (how STT writes "one forty") → 140
  s = s.replace(/(\d)\s*[-–]\s*(\d)/g, '$1 / $2'); // "150-100" → "150 / 100"
  s = s.replace(/\//g, ' / ');
  s = s.replace(/(\d)([a-zऀ-ॿ])/g, '$1 $2'); // "150by100", "7महीने"
  s = s.replace(/([a-zऀ-ॿ])(\d)/g, '$1 $2');
  s = s.replace(/(\d)\s+(st|nd|rd|th)\b/g, '$1$2'); // keep "7th" together
  s = s.replace(/(\d)\.(?!\d)/g, '$1 '); // "100." at sentence end, keep 8.5
  s = s.replace(/[,।॥;!?"“”'‘’()\[\]{}]+/g, ' | ');
  s = s.replace(/(^|\s)\.(\s|$)/g, ' | ');
  s = s.replace(/(\D)\.(\s|$)/g, '$1 | ');
  return s.split(/\s+/).filter(Boolean);
}

/** Levenshtein distance, used for matching a heard name to the ASHA's line list. */
export function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 0..1 similarity between two already-normalised strings. */
export function similarity(a, b) {
  const max = Math.max(a.length, b.length) || 1;
  return 1 - editDistance(a, b) / max;
}

/** Collapse vowel-length and spelling noise so "सुनिता"≈"सुनीता", "sunitha"≈"sunita". */
export function skeleton(s) {
  return norm(s)
    .replace(/[ािीुूेैोौंःृ्]/g, (m) => ({ 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'e', 'ो': 'o', 'ौ': 'o', 'ं': 'n', 'ः': '', 'ृ': 'r', '्': '' }[m]))
    .replace(/aa/g, 'a').replace(/ee|ii/g, 'i').replace(/oo|uu/g, 'u')
    .replace(/th/g, 't').replace(/dh/g, 'd').replace(/bh/g, 'b').replace(/kh/g, 'k')
    .replace(/sh/g, 's').replace(/w/g, 'v')
    .replace(/\s+/g, ' ')
    .trim();
}
