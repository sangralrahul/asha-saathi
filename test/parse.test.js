import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUtterance, problemsOf, mergeDraft, detectYesNo } from '../public/js/core/parse.js';
import { numberize } from '../public/js/core/numbers.js';
import { tokenize } from '../public/js/core/text.js';

const LINE_LIST = [
  { id: 'w1', name: { hi: 'सुनीता देवी', en: 'Sunita Devi' } },
  { id: 'w2', name: { hi: 'पूजा कुमारी', en: 'Pooja Kumari' } },
  { id: 'w3', name: { hi: 'रेखा देवी', en: 'Rekha Devi' } },
  { id: 'w8', name: { hi: 'सरिता देवी', en: 'Sarita Devi' } },
];
const parse = (text, expect) => parseUtterance(text, { beneficiaries: LINE_LIST, expect });
const nums = (text) => numberize(tokenize(text)).filter((x) => x.t === 'num').map((x) => x.v);

test('spoken Hindi numbers become digits', () => {
  assert.deepEqual(nums('एक सौ पचास'), [150]);
  assert.deepEqual(nums('डेढ़ सौ बटा सौ'), [150, 100]);
  assert.deepEqual(nums('सवा सौ'), [125]);
  assert.deepEqual(nums('पौने दो सौ'), [175]);
  assert.deepEqual(nums('एक सौ साठ बटा एक सौ दस'), [160, 110]);
  assert.deepEqual(nums('निन्यानवे'), [99]);
  assert.deepEqual(nums('साढ़े आठ'), [8.5]);
  assert.deepEqual(nums('१५० बटा ९०'), [150, 90]);
});

test('English and transliterated English numbers', () => {
  assert.deepEqual(nums('one forty by ninety'), [140, 90]);
  assert.deepEqual(nums('one hundred forty'), [140]);
  assert.deepEqual(nums('1:40 by 90'), [140, 90]); // how speech engines write "one forty"
  assert.deepEqual(nums('वन फोर्टी'), [140]);
});

test('the Round 1 sentence fills the whole record', () => {
  const p = parse('सुनीता देवी, सातवाँ महीना, बीपी 150 बटा 100, पैरों में सूजन');
  assert.equal(p.fields.name.beneficiaryId, 'w1');
  assert.equal(p.fields.month.value, 7);
  assert.deepEqual(p.fields.bp, { sys: 150, dia: 100 });
  assert.deepEqual(p.symptoms, ['swelling_feet']);
});

test('Hinglish typed in Latin script', () => {
  const p = parse('sunita devi 7 mahine bp 150/100 pairo me sujan');
  assert.equal(p.fields.name.beneficiaryId, 'w1');
  assert.equal(p.fields.month.value, 7);
  assert.deepEqual(p.fields.bp, { sys: 150, dia: 100 });
  assert.deepEqual(p.symptoms, ['swelling_feet']);
});

test('English spoken into a Hindi recogniser (Devanagari transliteration)', () => {
  const p = parse('सुनिता देवी सेवंथ मंथ बीपी 1:40 बाय 90 स्वेलिंग इन फीट');
  assert.equal(p.fields.name.beneficiaryId, 'w1');
  assert.equal(p.fields.month.value, 7);
  assert.deepEqual(p.fields.bp, { sys: 140, dia: 90 });
  assert.deepEqual(p.symptoms, ['swelling_feet']);
});

test('"ऊपर वाला … नीचे वाला" is how many people say BP', () => {
  const p = parse('ऊपर वाला 145 नीचे वाला 95');
  assert.deepEqual(p.fields.bp, { sys: 145, dia: 95 });
});

test('an impossible BP is flagged, never guessed', () => {
  const p = parse('सरिता देवी छठा महीना बीपी 15 बटा 100');
  assert.deepEqual(p.fields.bp, { invalid: { sys: 15, dia: 100 } });
  const problems = problemsOf(mergeDraft({}, p));
  assert.equal(problems[0].field, 'bp');
  assert.equal(problems[0].kind, 'invalid');
});

test('half a BP is asked for again', () => {
  const p = parse('सरिता देवी बीपी 150 बच्चा कम हिल रहा है');
  assert.deepEqual(p.fields.bp, { partial: 150 });
  assert.ok(p.symptoms.includes('reduced_fetal_movement'));
});

test('two loose numbers are questioned instead of assumed to be BP', () => {
  const p = parse('सुनीता देवी 150 100 सूजन');
  assert.equal(p.fields.bp, undefined);
  assert.deepEqual(p.stray, [150, 100]);
});

test('a bare pair is accepted as BP when BP was the question', () => {
  assert.deepEqual(parse('एक सौ चालीस नब्बे', 'bp').fields.bp, { sys: 140, dia: 90 });
});

test('negation: "सूजन नहीं है" is not swelling', () => {
  const p = parse('पूजा कुमारी, बीपी 110 बटा 70, सूजन नहीं है');
  assert.deepEqual(p.symptoms, []);
  assert.deepEqual(p.negated, ['swelling']);
});

test('negation stays inside its own clause', () => {
  const p = parse('सिर दर्द नहीं है पर पैरों में सूजन है');
  assert.deepEqual(p.symptoms, ['swelling_feet']);
  assert.deepEqual(p.negated, ['headache']);
});

test('"खून की कमी" (anaemia) is not bleeding; "खून आ रहा" is', () => {
  assert.ok(!parse('सुनीता देवी को खून की कमी है').symptoms.includes('bleeding'));
  assert.ok(parse('पूजा कुमारी खून आ रहा है').symptoms.includes('bleeding'));
});

test('a name not on the line list is not forced onto a similar one', () => {
  const p = parse('आज मैं रीता देवी के घर गई थी');
  assert.equal(p.fields.name.source, 'spoken');
  assert.equal(p.fields.name.text, 'रीता देवी');
});

test('weeks of pregnancy become a month; Hb with साढ़े', () => {
  const p = parse('पूजा कुमारी 32 हफ्ते की है बीपी 130/85 वजन 58 किलो एचबी साढ़े छह');
  assert.equal(p.fields.month.value, 8);
  assert.equal(p.fields.weight.value, 58);
  assert.equal(p.fields.hb.value, 6.5);
});

test('yes / no, including the Hindi question tag "ना"', () => {
  assert.equal(detectYesNo('हाँ'), 'yes');
  assert.equal(detectYesNo('हाँ जी सही है'), 'yes');
  assert.equal(detectYesNo('ठीक है ना'), 'yes');
  assert.equal(detectYesNo('जी नहीं'), 'no');
  assert.equal(detectYesNo('मत भेजो'), 'no');
  assert.equal(detectYesNo('yes, send it'), 'yes');
});

test('vaccine question is recognised as a question, not a visit', () => {
  assert.equal(parse('इस हफ़्ते किस बच्चे का टीका है?').intent, 'vaccines');
});

test('a correction replaces only what was corrected', () => {
  let d = mergeDraft({}, parse('सुनीता देवी सातवां महीना बीपी 150 बटा 100 पैरों में सूजन'));
  d = mergeDraft(d, parse('नहीं, बीपी 140 बटा 90, सूजन नहीं है'));
  assert.equal(d.name.text, 'सुनीता देवी');
  assert.equal(d.month.value, 7);
  assert.deepEqual(d.bp, { sys: 140, dia: 90 });
  assert.deepEqual(d.symptoms, []);
});
