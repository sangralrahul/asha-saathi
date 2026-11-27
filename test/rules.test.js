import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../public/js/core/rules.js';
import { dueSoon, SCHEDULE } from '../public/js/core/vaccines.js';
import { buildSeed } from '../server/seed.js';

test('BP below 140/90 with no symptoms: green sticker', () => {
  const r = evaluate({ bp: { sys: 130, dia: 85 }, symptoms: [] });
  assert.equal(r.level, 'normal');
  assert.equal(r.sticker, 'green');
});

test('BP 140/90 or above: refer to PHC today (either number is enough)', () => {
  assert.equal(evaluate({ bp: { sys: 150, dia: 100 } }).level, 'refer');
  assert.equal(evaluate({ bp: { sys: 140, dia: 80 } }).level, 'refer');
  assert.equal(evaluate({ bp: { sys: 130, dia: 90 } }).level, 'refer');
  assert.equal(evaluate({ bp: { sys: 150, dia: 100 } }).advice.en, 'Send her to the PHC today.');
});

test('severe range or high BP with headache / blurred vision: urgent, call 108', () => {
  assert.equal(evaluate({ bp: { sys: 160, dia: 100 } }).level, 'urgent');
  assert.equal(evaluate({ bp: { sys: 150, dia: 110 } }).level, 'urgent');
  const r = evaluate({ bp: { sys: 145, dia: 95 }, symptoms: ['headache', 'blurred_vision'] });
  assert.equal(r.level, 'urgent');
  assert.ok(r.reasons.some((x) => x.code === 'bp_with_features'));
});

test('bleeding or fits are urgent whatever the BP', () => {
  assert.equal(evaluate({ bp: { sys: 110, dia: 70 }, symptoms: ['bleeding'] }).level, 'urgent');
  assert.equal(evaluate({ symptoms: ['convulsions'] }).level, 'urgent');
});

test('severe anaemia and other danger signs: refer', () => {
  assert.equal(evaluate({ hb: { value: 6.5 } }).level, 'refer');
  assert.equal(evaluate({ hb: { value: 9 } }).level, 'normal');
  assert.equal(evaluate({ symptoms: ['reduced_fetal_movement'] }).level, 'refer');
  assert.equal(evaluate({ symptoms: ['fever'] }).level, 'refer');
});

test('swelling of the feet alone is not a danger sign', () => {
  assert.equal(evaluate({ bp: { sys: 120, dia: 80 }, symptoms: ['swelling_feet'] }).level, 'normal');
});

test('vaccines: only the next pending dose, within the week or overdue', () => {
  const today = new Date(2026, 10, 28);
  const children = [
    { name: { hi: 'अ', en: 'A' }, dob: '2026-08-25', given: ['birth', '6w', '10w'] }, // 14w due 1 Dec
    { name: { hi: 'ब', en: 'B' }, dob: '2026-10-11', given: ['birth'] }, // 6w due 22 Nov: overdue
    { name: { hi: 'स', en: 'C' }, dob: '2026-10-29', given: ['birth'] }, // 6w due 10 Dec: not this week
  ];
  const due = dueSoon(children, today, 7);
  assert.deepEqual(due.map((d) => [d.child.name.en, d.group.key, d.inDays]), [['B', '6w', -6], ['A', '14w', 3]]);
});

test('demo seed always has a 7th-month pregnancy and children due this week', () => {
  const seed = buildSeed(new Date());
  assert.equal(seed.women.find((w) => w.id === 'w1').month, 7);
  assert.ok(dueSoon(seed.children, new Date(), 7).length >= 3);
  assert.equal(SCHEDULE[0].key, 'birth');
});
