// Danger-sign rules for a pregnant woman's home visit.
//
// These do not diagnose. They encode referral triggers that NHM training material already
// teaches, so the ASHA hears the same instruction an ANM would give. Thresholds are kept in
// one place so a district can change them.
//
// Sources (full links in README.md):
//  NHSRC 2021, "Care During Pregnancy and Childbirth — Training Manual for CHO at AB-HWC":
//    p.20  BP 140 systolic and/or 90 diastolic or more = high BP; diastolic above 110 = danger sign
//    p.17  ask about fever, generalised or facial swelling, severe headache, blurred vision,
//          decreased or absent foetal movements
//    p.27  severe anaemia (Hb below 7 g/dl) → refer
//    p.31, p.43  any bleeding in pregnancy is dangerous;  p.32  leaking of fluid → FRU
//    p.32, p.44  convulsions / fits → FRU
//  PMSMA (MoHFW): a high-risk pregnancy is marked with a red sticker on the MCP card.
import { SYMPTOM_BY_CODE } from './parse.js';

export const THRESHOLDS = {
  sysHigh: 140, // NHSRC p.20
  diaHigh: 90, // NHSRC p.20
  sysSevere: 160, // severe-range hypertension (WHO / FOGSI)
  diaSevere: 110, // NHSRC p.20: diastolic above 110 is a danger sign
  hbSevere: 7, // NHSRC p.27
};

const URGENT_SYMPTOMS = ['bleeding', 'convulsions', 'unconscious'];
const REFER_SYMPTOMS = ['fever', 'reduced_fetal_movement', 'water_leak', 'swelling_face_hands', 'headache', 'blurred_vision', 'abdominal_pain', 'breathlessness'];
const SEVERE_FEATURES = ['headache', 'blurred_vision', 'abdominal_pain', 'breathlessness', 'swelling_face_hands'];

export const ADVICE = {
  refer: { hi: 'आज ही PHC भेजिए।', en: 'Send her to the PHC today.' },
  urgent: { hi: 'अभी 108 बुलाइए और FRU (CHC या ज़िला अस्पताल) ले जाइए।', en: 'Call 108 now and take her to the FRU (CHC or district hospital).' },
  normal: { hi: 'कोई खतरे का संकेत नहीं मिला।', en: 'No danger sign found.' },
};

/**
 * @returns {{ level: 'normal'|'refer'|'urgent', sticker: 'green'|'red', reasons: {code:string, hi:string, en:string}[], advice: {hi:string, en:string} }}
 */
export function evaluate(visit) {
  const reasons = [];
  let level = 'normal';
  const raise = (to) => {
    if (to === 'urgent' || (to === 'refer' && level === 'normal')) level = to;
  };
  const symptoms = new Set(visit.symptoms || []);
  const bp = visit.bp && Number.isFinite(visit.bp.sys) && Number.isFinite(visit.bp.dia) ? visit.bp : null;

  if (bp) {
    const severe = bp.sys >= THRESHOLDS.sysSevere || bp.dia >= THRESHOLDS.diaSevere;
    const high = bp.sys >= THRESHOLDS.sysHigh || bp.dia >= THRESHOLDS.diaHigh;
    if (severe) {
      raise('urgent');
      reasons.push({ code: 'bp_severe', hi: `बीपी ${bp.sys}/${bp.dia} — बहुत ज़्यादा (160/110 या ऊपर)`, en: `BP ${bp.sys}/${bp.dia} — severe range (160/110 or above)` });
    } else if (high) {
      raise('refer');
      reasons.push({ code: 'bp_high', hi: `बीपी ${bp.sys}/${bp.dia} — 140/90 या उससे ज़्यादा`, en: `BP ${bp.sys}/${bp.dia} — 140/90 or above` });
    }
    const features = SEVERE_FEATURES.filter((s) => symptoms.has(s));
    if (high && features.length) {
      raise('urgent');
      reasons.push({
        code: 'bp_with_features',
        hi: `ज़्यादा बीपी के साथ ${features.map((f) => SYMPTOM_BY_CODE[f].hi).join(', ')}`,
        en: `high BP with ${features.map((f) => SYMPTOM_BY_CODE[f].en).join(', ')}`,
      });
    }
    if (high && (symptoms.has('swelling_feet') || symptoms.has('swelling'))) {
      reasons.push({ code: 'bp_with_swelling', hi: 'ज़्यादा बीपी के साथ सूजन', en: 'high BP with swelling' });
    }
  }

  if (Number.isFinite(visit.hb?.value) && visit.hb.value < THRESHOLDS.hbSevere) {
    raise('refer');
    reasons.push({ code: 'hb_severe', hi: `एचबी ${visit.hb.value} — 7 से कम (गंभीर खून की कमी)`, en: `Hb ${visit.hb.value} — below 7 (severe anaemia)` });
  }

  for (const code of URGENT_SYMPTOMS) {
    if (symptoms.has(code)) {
      raise('urgent');
      reasons.push({ code, hi: SYMPTOM_BY_CODE[code].hi, en: SYMPTOM_BY_CODE[code].en });
    }
  }
  const featuresCounted = new Set(reasons.some((r) => r.code === 'bp_with_features') ? SEVERE_FEATURES : []);
  for (const code of REFER_SYMPTOMS) {
    if (symptoms.has(code) && !featuresCounted.has(code)) {
      raise('refer');
      reasons.push({ code, hi: SYMPTOM_BY_CODE[code].hi, en: SYMPTOM_BY_CODE[code].en });
    }
  }

  return { level, sticker: level === 'normal' ? 'green' : 'red', reasons, advice: ADVICE[level] };
}
