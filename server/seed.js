// Demo village: one ASHA, her ANM, the pregnant women on her line list and the
// children she tracks for vaccines. Dates are built relative to today so the demo
// always has a 7th-month pregnancy and children due this week.

const DAY = 86400000;
// Dates are plain local calendar days ("2026-08-25"), never UTC timestamps,
// so "due today" means today in the village, whatever the server's timezone.
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n, today) => {
  const d = new Date(today);
  d.setDate(d.getDate() - n);
  return ymd(d);
};
const monthsAgo = (m, extraDays, today) => {
  const d = new Date(today);
  d.setMonth(d.getMonth() - m);
  d.setDate(d.getDate() - extraDays);
  return ymd(d);
};
const fromYmd = (s) => {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** Month of pregnancy (1–10) from the last menstrual period. */
export function monthFromLmp(lmp, today = new Date()) {
  const days = Math.floor((today - fromYmd(lmp)) / DAY);
  return Math.min(10, Math.max(1, Math.floor(days / 30.44) + 1));
}

export function buildSeed(today = new Date()) {
  const women = [
    ['w1', 'सुनीता देवी', 'Sunita Devi', 'रमेश', 'Ramesh', 3, 200],
    ['w2', 'पूजा कुमारी', 'Pooja Kumari', 'अजय', 'Ajay', 1, 140],
    ['w3', 'रेखा देवी', 'Rekha Devi', 'सुरेश', 'Suresh', 2, 232],
    ['w4', 'ममता देवी', 'Mamta Devi', 'राजू', 'Raju', 4, 170],
    ['w5', 'गीता यादव', 'Geeta Yadav', 'मनोज', 'Manoj', 2, 105],
    ['w6', 'आरती देवी', 'Aarti Devi', 'विनोद', 'Vinod', 5, 258],
    ['w7', 'नीलम कुमारी', 'Neelam Kumari', 'संजय', 'Sanjay', 1, 75],
    ['w8', 'सरिता देवी', 'Sarita Devi', 'राकेश', 'Rakesh', 3, 165],
  ].map(([id, hi, en, hHi, hEn, ward, lmpDays]) => {
    const lmp = daysAgo(lmpDays, today);
    return { id, name: { hi, en }, husband: { hi: hHi, en: hEn }, ward, lmp, month: monthFromLmp(lmp, today) };
  });

  // given: dose groups already received (keys from public/js/core/vaccines.js)
  const children = [
    { id: 'c1', name: { hi: 'पिंकी', en: 'Pinky' }, mother: { hi: 'सीमा देवी', en: 'Seema Devi' }, dob: daysAgo(95, today), given: ['birth', '6w', '10w'] },
    { id: 'c2', name: { hi: 'आर्यन', en: 'Aryan' }, mother: { hi: 'कविता', en: 'Kavita' }, dob: daysAgo(66, today), given: ['birth', '6w'] },
    { id: 'c3', name: { hi: 'अनु', en: 'Anu' }, mother: { hi: 'प्रियंका', en: 'Priyanka' }, dob: monthsAgo(9, -2, today), given: ['birth', '6w', '10w', '14w'] },
    { id: 'c4', name: { hi: 'राहुल', en: 'Rahul' }, mother: { hi: 'मीरा', en: 'Meera' }, dob: daysAgo(48, today), given: ['birth'] },
    { id: 'c5', name: { hi: 'गोलू', en: 'Golu' }, mother: { hi: 'अनीता', en: 'Anita' }, dob: daysAgo(30, today), given: ['birth'] },
    { id: 'c6', name: { hi: 'मुन्नी', en: 'Munni' }, mother: { hi: 'सुषमा', en: 'Sushma' }, dob: monthsAgo(15, 10, today), given: ['birth', '6w', '10w', '14w', '9m'] },
  ];

  return {
    asha: { id: 'asha-1', name: { hi: 'रीना देवी', en: 'Reena Devi' }, phone: '+91 90000 00011' },
    anm: { id: 'anm-1', name: { hi: 'सुमन वर्मा', en: 'Suman Verma' }, short: { hi: 'सुमन दीदी', en: 'Suman didi' }, phone: '+91 90000 00022' },
    place: { village: { hi: 'रामपुर', en: 'Rampur' }, subCentre: { hi: 'रामपुर उपकेंद्र', en: 'Rampur Sub-Centre' }, phc: { hi: 'PHC रामपुर', en: 'PHC Rampur' } },
    women,
    children,
  };
}
