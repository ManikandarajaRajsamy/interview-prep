// Run: node --test tests/
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const P = require('../js/planner.js');
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/questions.js'), 'utf8') + ';this.DATA=DATA;', ctx);
const QS = JSON.parse(JSON.stringify(ctx.DATA)).map(d => ({ id: d[0], topic: d[1] }));
// these tests cover the Mon–Sat + Sunday-review pattern (still available in Settings)
const S = P.normalizeSettings({ study_days: [1, 2, 3, 4, 5, 6], weekly_review_day: 0 });
const DAILY = P.normalizeSettings(null);
const MONDAY = '2026-11-30';

test('all 275 questions with correct topic counts', () => {
  assert.strictEqual(QS.length, 275);
  const c = {}; QS.forEach(q => c[q.topic] = (c[q.topic] || 0) + 1);
  assert.deepStrictEqual(c, { js: 100, ts: 55, ng: 120 });
  assert.strictEqual(new Set(QS.map(q => q.id)).size, 275);
});

test('default plan: 20 study days, 14/day, day 19 = 12, day 20 = 11, Sundays excluded', () => {
  const r = P.project(QS, S, () => false, MONDAY);
  const study = r.days.filter(d => d.type === 'study');
  assert.strictEqual(study.length, 20);
  study.slice(0, 18).forEach(d => assert.strictEqual(d.count, 14));
  assert.strictEqual(study[18].count, 12);
  assert.strictEqual(study[19].count, 11);
  assert.strictEqual(study.reduce((a, d) => a + d.count, 0), 275);
  r.days.filter(d => d.type === 'review').forEach(d => { assert.strictEqual(P.date.dow(d.date), 0); assert.strictEqual(d.count, 0); });
});

test('weekly targets 84 / 84 / 84 / 23', () => {
  const r = P.project(QS, S, () => false, MONDAY);
  const weeks = {}; r.days.forEach(d => { const w = P.date.weekStart(d.date); weeks[w] = (weeks[w] || 0) + d.count; });
  assert.deepStrictEqual(Object.values(weeks), [84, 84, 84, 23]);
});

test('no duplicate allocations and original order preserved', () => {
  const r = P.project(QS, S, () => false, MONDAY);
  const all = []; r.days.forEach(d => d.alloc && ['js', 'ts', 'ng'].forEach(t => all.push(...d.alloc[t])));
  assert.strictEqual(new Set(all).size, 275);
  ['js', 'ts', 'ng'].forEach(t => {
    const seq = all.filter(id => id.startsWith(t + '-'));
    assert.deepStrictEqual(seq, QS.filter(q => q.topic === t).map(q => q.id));
  });
});

test('missed questions come first the next day (carry-forward priority)', () => {
  const day1 = P.allocate(QS, P.targets(S), () => true);
  // user did nothing on day 1: the same questions are allocated again
  const day2 = P.allocate(QS, P.targets(S), () => true);
  assert.deepStrictEqual(day2, day1);
  // user practised only js-1..js-3: day 2 starts with js-4, js-5 (pending), then new ones
  const done = new Set(['js-1', 'js-2', 'js-3']);
  const d2 = P.allocate(QS, P.targets(S), id => !done.has(id));
  assert.deepStrictEqual(d2.js, ['js-4', 'js-5', 'js-6', 'js-7', 'js-8']);
});

test('a finished topic gives its slots to unfinished topics', () => {
  const done = new Set(QS.filter(q => q.topic === 'ts').map(q => q.id));
  const a = P.allocate(QS, P.targets(S), id => !done.has(id));
  assert.strictEqual(a.ts.length, 0);
  assert.strictEqual(a.js.length + a.ng.length, 14);
});

test('practised/confident questions are never scheduled as new', () => {
  const done = new Set(['js-1', 'ng-1', 'ts-1']);
  const r = P.project(QS, S, id => done.has(id), MONDAY);
  const all = []; r.days.forEach(d => d.alloc && ['js', 'ts', 'ng'].forEach(t => all.push(...d.alloc[t])));
  assert.ok(!all.includes('js-1') && !all.includes('ng-1') && !all.includes('ts-1'));
  assert.strictEqual(all.length, 272);
});

test('default timetable 07:00-09:00 with 30 minute sessions', () => {
  const s = P.sessionSlots(S).map(x => [x.topic, x.start, x.end]);
  assert.deepStrictEqual(s, [['js', '07:00', '07:30'], ['ts', '07:30', '08:00'], ['ng', '08:00', '08:30'], [null, '08:30', '09:00']]);
});

test('revision priority: overdue first, then lowest confidence', () => {
  const conf = { a: 4, b: 1, c: 2 };
  const revs = [{ question_id: 'a', revision_date: '2026-11-29' }, { question_id: 'b', revision_date: '2026-11-30' }, { question_id: 'c', revision_date: '2026-11-30' }];
  assert.deepStrictEqual(P.prioritizeRevisions(revs, id => conf[id], '2026-11-30').map(r => r.question_id), ['a', 'b', 'c']);
});

test('new default: study every day, no review day, finishes 275 in 20 calendar days; "no weekly review" is kept', () => {
  assert.deepStrictEqual(DAILY.study_days, [0, 1, 2, 3, 4, 5, 6]); assert.strictEqual(DAILY.weekly_review_day, null);
  const r = P.project(QS, DAILY, () => false, MONDAY);
  assert.ok(r.days.every(d => d.type === 'study'));
  assert.strictEqual(r.finishDate, '2026-12-19');
  assert.strictEqual(P.normalizeSettings({ weekly_review_day: null }).weekly_review_day, null);
  assert.strictEqual(P.normalizeSettings({ weekly_review_day: 0 }).weekly_review_day, 0);
});
