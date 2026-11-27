// Which children in the ASHA's area are due a vaccine this week.
// Schedule: National Immunization Schedule (MoHFW / NHM), infant doses.
// JE doses apply only in endemic districts.

export const SCHEDULE = [
  { key: 'birth', days: 0, hi: 'जन्म के टीके', en: 'birth doses', vaccines: ['BCG', 'OPV-0', 'Hep-B birth dose'] },
  { key: '6w', days: 42, hi: '6 हफ़्ते के टीके', en: '6-week doses', vaccines: ['OPV-1', 'Pentavalent-1', 'RVV-1', 'fIPV-1', 'PCV-1'] },
  { key: '10w', days: 70, hi: '10 हफ़्ते के टीके', en: '10-week doses', vaccines: ['OPV-2', 'Pentavalent-2', 'RVV-2'] },
  { key: '14w', days: 98, hi: '14 हफ़्ते के टीके', en: '14-week doses', vaccines: ['OPV-3', 'Pentavalent-3', 'fIPV-2', 'RVV-3', 'PCV-2'] },
  { key: '9m', months: 9, hi: '9 महीने के टीके', en: '9-month doses', vaccines: ['MR-1', 'PCV booster', 'fIPV-3', 'Vitamin A (1st)', 'JE-1 where endemic'] },
  { key: '16m', months: 16, hi: '16 महीने के टीके', en: '16–24-month doses', vaccines: ['MR-2', 'DPT booster-1', 'OPV booster', 'Vitamin A (2nd)', 'JE-2 where endemic'] },
];

const DAY = 86400000;
const startOfDay = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

// "2026-08-25" is a calendar day; read it as local midnight, not UTC.
const fromYmd = (s) => {
  if (s instanceof Date) return new Date(s);
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function dueDate(dob, group) {
  const d = startOfDay(fromYmd(dob));
  if (group.months) d.setMonth(d.getMonth() + group.months);
  else d.setDate(d.getDate() + group.days);
  return d;
}

/** Children whose next pending dose group is overdue or falls within `days` days. */
export function dueSoon(children, today = new Date(), days = 7) {
  const t0 = startOfDay(today);
  const out = [];
  for (const child of children) {
    const given = new Set(child.given || []);
    const next = SCHEDULE.find((g) => !given.has(g.key));
    if (!next) continue;
    const due = dueDate(child.dob, next);
    const inDays = Math.round((due - t0) / DAY);
    if (inDays <= days) out.push({ child, group: next, due: `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`, inDays });
  }
  return out.sort((a, b) => a.inDays - b.inDays);
}

export function whenHi(inDays) {
  if (inDays < 0) return `${-inDays} दिन से बाकी`;
  if (inDays === 0) return 'आज';
  if (inDays === 1) return 'कल';
  if (inDays === 2) return 'परसों';
  return `${inDays} दिन में`;
}
export function whenEn(inDays) {
  if (inDays < 0) return `${-inDays} days overdue`;
  if (inDays === 0) return 'today';
  if (inDays === 1) return 'tomorrow';
  return `in ${inDays} days`;
}

export function vaccineAnswer(list) {
  if (!list.length) {
    return { hi: 'इस हफ़्ते किसी बच्चे का टीका बाकी नहीं है।', en: 'No child is due a vaccine this week.' };
  }
  const hi = list.map((x) => `${x.child.name.hi} — ${x.group.hi}, ${whenHi(x.inDays)}`).join('। ');
  const en = list.map((x) => `${x.child.name.en} — ${x.group.en}, ${whenEn(x.inDays)}`).join('. ');
  return {
    hi: `इस हफ़्ते ${list.length} बच्चों के टीके हैं। ${hi}।`,
    en: `${list.length} children are due this week. ${en}.`,
  };
}
