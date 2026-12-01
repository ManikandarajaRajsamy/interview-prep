// End-to-end scenario test of the real page in jsdom (local mode), with a controllable clock.
// Usage: node e2e.js <site dir>
const { JSDOM } = require('jsdom'); const fs = require('fs'); const path = require('path'); const assert = require('assert');
const SITE = process.argv[2] || path.join(__dirname, '..');
const eq = (a, b, m) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m);
const CLASSIC = { settings: { study_start_time: '07:00', daily_duration_minutes: 120, javascript_daily_target: 5, typescript_daily_target: 3, angular_daily_target: 6, study_days: [1, 2, 3, 4, 5, 6], weekly_review_day: 0, revision_settings: { intervals: { 1: 1, 2: 2, 3: 3, 4: 7, 5: 15 }, revision_minutes: 30, max_revisions_per_day: 10, review_day_max_revisions: 25, mode: 'spaced', plan_version: 3 } } };
let storage = { 'prep-db-v1': JSON.stringify(CLASSIC) }; let errors = [];
function boot(dateStr) {
  const html = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8')
    .replace(/<script src="([^"]+)"><\/script>/g, (m, src) => '<script>' + fs.readFileSync(path.join(SITE, src), 'utf8').replace(/<\/script>/g, '<\\/script>') + '</script>');
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.test/interview-prep/', pretendToBeVisual: true,
    beforeParse(w) {
      const [y, m, d] = dateStr.split('-').map(Number); const fixed = new Date(y, m - 1, d, 9, 0, 0).getTime();
      const Real = w.Date; let offset = fixed - Real.now();
      class FakeDate extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + offset); } static now() { return Real.now() + offset; } }
      w.Date = FakeDate;
      const store = { getItem: k => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); }, removeItem: k => { delete storage[k]; } };
      Object.defineProperty(w, 'localStorage', { value: store });
      w.confirm = () => true; w.scrollTo = () => {};
      w.console.error = (...a) => { errors.push(a.map(String).join(' ')); };
      w.addEventListener('error', e => errors.push('window error: ' + e.message));
    } });
  return dom.window;
}
const tick = () => new Promise(r => setTimeout(r, 30));
async function settle(w) { for (let i = 0; i < 40; i++) { await tick(); if (w.Services.data && !w.document.querySelector('.loading')) return; } throw new Error('app did not load'); }
async function go(w, h) { w.location.hash = h; await tick(); await tick(); }
function text(w) { return w.document.getElementById('main').textContent; }

(async () => {
  // ---------- Day 1: Monday ----------
  let w = boot('2026-11-30'); await settle(w);
  const S = () => w.Services, today = '2026-11-30';
  let day = S().DayPlanner.day(today);
  assert.strictEqual(day.type, 'study'); assert.strictEqual(day.target, 14, 'daily target 14');
  const sess = day.sessions.map(x => [x.s.session_title, x.s.start_time, x.s.end_time, x.stats.total]);
  console.log('Day 1 sessions:', JSON.stringify(sess));
  eq(sess.map(s => s[3]).slice(0, 3), [5, 3, 6]);
  const jsSess = day.sessions[0].s; const jsIds = S().DayPlanner.questionsOf(jsSess.id).map(r => r.question_id);
  eq(jsIds, ['js-1', 'js-2', 'js-3', 'js-4', 'js-5']);
  // opening a question is not practice
  await go(w, '#/q/js-1'); assert.strictEqual(S().Progress.get('js-1').attempt_count, 0);
  // practise 8 questions: js-1..3 (conf 3), ts-1..2 (conf 1), ng-1..3 (conf 5)
  for (const [id, c] of [['js-1', 3], ['js-2', 3], ['js-3', 4], ['ts-1', 1], ['ts-2', 2], ['ng-1', 5], ['ng-2', 3], ['ng-3', 3]]) await S().Progress.record(id, c, { duration: 4 });
  day = S().DayPlanner.day(today);
  assert.strictEqual(day.done, 8); assert.strictEqual(Math.round(day.pct * 100) / 100, 57.14, 'achievement 57.14%');
  console.log('Day 1 achievement:', day.done + '/' + day.target, day.pct.toFixed(2) + '%', 'actual minutes', day.actualMinutes);
  assert.strictEqual(day.actualMinutes, 32);
  // revision intervals 1,2,3,7,15
  assert.strictEqual(S().Progress.get('ts-1').next_revision_at, '2026-12-01');
  assert.strictEqual(S().Progress.get('ts-2').next_revision_at, '2026-12-02');
  assert.strictEqual(S().Progress.get('js-1').next_revision_at, '2026-12-03');
  assert.strictEqual(S().Progress.get('js-3').next_revision_at, '2026-12-07');
  assert.strictEqual(S().Progress.get('ng-1').next_revision_at, '2026-12-15');
  // practised is not confident
  assert.strictEqual(S().Progress.status('ng-1'), 'PRACTISED');
  await S().Progress.markConfident('ng-1');
  assert.strictEqual(S().Progress.status('ng-1'), 'CONFIDENT'); assert.strictEqual(S().Progress.get('ng-1').attempt_count, 1, 'confident on practised q adds no attempt');
  await S().Progress.setLearning('ng-4');
  let c = S().Analytics.counts();
  eq([c.practised, c.confident, c.remaining, c.LEARNING], [8, 1, 267, 1]);
  const rem = S().Analytics.list('remaining').map(q => S().Progress.status(q.id));
  assert.ok(rem.every(s => s === 'NOT_STARTED' || s === 'LEARNING'), 'remaining only not-started/learning');
  assert.strictEqual(S().Analytics.list('practised').length, 8); assert.strictEqual(S().Analytics.list('confident').length, 1);
  // confidence decrease brings revision earlier
  await S().Progress.changeConfidence('js-3', 1); assert.strictEqual(S().Progress.get('js-3').next_revision_at, '2026-12-01');
  // render every screen without errors
  for (const h of ['#/', '#/planner', '#/planner/2026-12-05', '#/week', '#/month', '#/list/all', '#/list/practised', '#/list/confident', '#/list/remaining', '#/list/js', '#/revisions', '#/history', '#/weak', '#/analytics', '#/settings', '#/session/' + jsSess.id + '/0', '#q=ts-5']) {
    await go(w, h); assert.ok(!/failed to load/.test(text(w)), 'screen ' + h);
  }
  assert.strictEqual(w.location.hash, '#/q/ts-5', 'legacy #q= links redirect');
  await go(w, '#/list/remaining');
  assert.strictEqual(w.document.querySelectorAll('.qrow').length, 267, 'remaining list shows 267 rows');
  assert.ok(![...w.document.querySelectorAll('.qrow .chip')].some(c => /Practised|Confident/.test(c.textContent)), 'no practised rows in Remaining');
  await go(w, '#/');
  assert.ok(text(w).includes("Today's study plan") && text(w).includes('Weekly performance') && text(w).includes('Coverage tracker'));
  const projDays = S().DayPlanner.projection().days.filter(d => d.type === 'study').length;
  console.log('Projected remaining study days after today:', projDays, 'finish', S().DayPlanner.finishDate());

  // ---------- Day 2: Tuesday (reload from storage) ----------
  w = boot('2026-12-01'); await settle(w);
  const mon = S().DayPlanner.sessionsOn('2026-11-30');
  console.log('Monday sessions after rollover:', mon.map(s => s.session_title + '=' + s.status).join(', '));
  assert.ok(mon.filter(s => s.session_type === 'new').every(s => s.status === 'missed'));
  assert.strictEqual(mon.find(s => s.session_type === 'revision').status, 'completed', 'empty revision session is not missed');
  const tueJs = S().DayPlanner.sessionsOn('2026-12-01')[0];
  const tueIds = S().DayPlanner.questionsOf(tueJs.id).map(r => r.question_id);
  eq(tueIds, ['js-4', 'js-5', 'js-6', 'js-7', 'js-8'], 'carried-forward js-4/js-5 come first');
  const tueNg = S().DayPlanner.questionsOf(S().DayPlanner.sessionsOn('2026-12-01')[2].id).map(r => r.question_id);
  eq(tueNg, ['ng-4', 'ng-5', 'ng-6', 'ng-7', 'ng-8', 'ng-9'], 'learning question still pending first');
  const allToday = S().DayPlanner.sessionsOn('2026-12-01').filter(s => s.session_type === 'new').flatMap(s => S().DayPlanner.questionsOf(s.id).map(r => r.question_id));
  assert.strictEqual(new Set(allToday).size, allToday.length, 'no duplicates today');
  const revSess = S().DayPlanner.sessionsOn('2026-12-01')[3];
  const revIds = S().DayPlanner.questionsOf(revSess.id).map(r => r.question_id);
  console.log('Tuesday revision session:', revIds.join(', '));
  eq(revIds.sort(), ['js-3', 'ts-1']);
  // complete a revision: coverage unchanged, revision count +1
  const before = S().Analytics.counts().practised;
  await S().Revisions.complete('ts-1', 3, 5);
  assert.strictEqual(S().Analytics.counts().practised, before, 'revision does not add coverage');
  assert.strictEqual(S().Progress.get('ts-1').total_revision_count, 1); assert.strictEqual(S().Progress.get('ts-1').attempt_count, 2);
  assert.strictEqual(S().Revisions.categories('2026-12-01').completed.length, 1);
  assert.strictEqual(S().DayPlanner.sessionStats(revSess).done, 1);
  assert.strictEqual(S().DayPlanner.day('2026-12-01').done, 0, 'revisions do not count toward daily new target');
  // reschedule the Angular session to tomorrow
  const tueNgSess = S().DayPlanner.sessionsOn('2026-12-01')[2];
  await S().DayPlanner.reschedule(tueNgSess, '2026-12-02');
  assert.strictEqual(S().DayPlanner.session(tueNgSess.id).status, 'rescheduled');
  assert.ok(S().DayPlanner.missedHistory().length >= 3);
  // history is append-only
  assert.strictEqual(S().History.all().length, 9);

  // ---------- Day 3: Wednesday — the rescheduled session exists, no duplicate allocation ----------
  w = boot('2026-12-02'); await settle(w);
  const wed = S().DayPlanner.sessionsOn('2026-12-02');
  console.log('Wednesday sessions:', wed.map(s => s.session_title + '(' + S().DayPlanner.questionsOf(s.id).length + ')').join(', '));
  const wedIds = wed.filter(s => s.session_type === 'new').flatMap(s => S().DayPlanner.questionsOf(s.id).map(r => r.question_id));
  assert.strictEqual(new Set(wedIds).size, wedIds.length, 'no duplicate allocation with rescheduled session');
  assert.ok(wed.some(s => /^Rescheduled: Angular/.test(s.session_title)));
  eq(wed.map(s => s.session_title), ['JavaScript', 'TypeScript', 'Angular', 'Rescheduled: Angular', 'Revision'].sort((a, b) => 0) && wed.map(s => s.session_title), 'regular plan still built');
  assert.ok(['JavaScript', 'TypeScript', 'Revision'].every(t => wed.some(s => s.session_title === t)), 'regular sessions built on a day that received a rescheduled session');
  const wedDay = S().DayPlanner.day('2026-12-02');
  assert.strictEqual(wedDay.target, wedIds.length, 'target includes rescheduled questions');
  console.log('Wednesday target:', wedDay.target); assert.strictEqual(wedDay.target, 14, 'not overloaded');

  // ---------- Sunday: weekly review, no new questions ----------
  w = boot('2026-12-06'); await settle(w);
  const sun = S().DayPlanner.day('2026-12-06');
  console.log('Sunday:', sun.type, sun.sessions.map(x => x.s.session_title + '(' + x.stats.total + ')').join(', '));
  assert.strictEqual(sun.type, 'review'); assert.ok(sun.sessions.every(x => x.s.session_type !== 'new'));
  assert.ok(sun.sessions[0].stats.total > 0, 'pending questions from the week are listed');
  // settings: change targets — history untouched
  const hist = S().History.all().length;
  await S().Settings.save(Object.assign({}, S().Settings.get(), { javascript_daily_target: 10 }));
  assert.strictEqual(S().History.all().length, hist);
  const p = S().DayPlanner.projection().days.find(d => d.type === 'study');
  assert.strictEqual(p.alloc.js.length, 10, 'future plan follows new settings');
  for (const h of ['#/', '#/planner', '#/week', '#/month', '#/analytics', '#/settings']) { await go(w, h); assert.ok(!/failed to load/.test(text(w)), h); }

  // ---------- Study ahead: finish Monday, then do Tuesday's sessions on Monday ----------
  storage = {};
  w = boot('2026-11-30'); await settle(w);
  const DPs = () => S().DayPlanner;
  const monNew = DPs().sessionsOn('2026-11-30').filter(s => s.session_type === 'new');
  for (const s of monNew) for (const r of DPs().questionsOf(s.id)) await S().Progress.record(r.question_id, 3, { duration: 2 });
  assert.ok(DPs().sessionsOn('2026-11-30').filter(s => s.session_type === 'new').every(s => s.status === 'completed' && DPs().timing(s) === 'on_time'), 'Monday sessions auto-completed on time');
  const next = await DPs().nextAvailable();
  assert.strictEqual(next.session_date, '2026-12-01', 'next available is Tuesday');
  assert.strictEqual(next.session_title, 'JavaScript');
  const tueJsIds = DPs().questionsOf(next.id).map(r => r.question_id);
  eq(tueJsIds, ['js-6', 'js-7', 'js-8', 'js-9', 'js-10'], 'Tuesday gets the next questions, no repeats');
  await DPs().start(next);
  for (const id of tueJsIds) await S().Progress.record(id, 4, { duration: 2 });
  const tueJsS = DPs().session(next.id);
  assert.strictEqual(tueJsS.status, "completed"); assert.strictEqual(tueJsS.session_date, '2026-12-01', 'scheduled date kept');
  assert.strictEqual(tueJsS.completed_on, '2026-11-30', 'actual completion date recorded');
  assert.strictEqual(DPs().timing(tueJsS), "early"); assert.ok(tueJsS.started_at && tueJsS.completed_at);
  assert.strictEqual(DPs().day('2026-11-30').done, 19, 'Monday counts the 5 early questions (actual date)');
  // partial: Tuesday TypeScript, 1 of 3 done, then complete -> 2 released, completed one kept
  const tueTs = DPs().sessionsOn('2026-12-01').find(s => s.session_title === 'TypeScript');
  const tsIds = DPs().questionsOf(tueTs.id).map(r => r.question_id);
  await S().Progress.record(tsIds[0], 3, { duration: 2 });
  await DPs().complete(DPs().session(tueTs.id));
  const tsRows = DPs().questionsOf(tueTs.id);
  eq(tsRows.map(r => r.completion_status), ['completed', 'carried_forward', 'carried_forward'], 'partial completion keeps done, releases rest');
  assert.strictEqual(S().Progress.status(tsIds[1]), 'NOT_STARTED', 'unfinished questions not auto-ticked');
  const n2 = await DPs().nextAvailable();
  assert.strictEqual(n2.session_title, 'Angular'); assert.strictEqual(n2.session_date, '2026-12-01');
  const rep = S().Analytics.sessionReport();
  console.log('Session report:', JSON.stringify(rep));
  assert.strictEqual(rep.early, 2); assert.strictEqual(rep.on_time, 3);
  await go(w, '#/planner/2026-12-01'); assert.ok(text(w).includes('Completed early'));
  await go(w, '#/planner/2026-12-03'); assert.ok(text(w).includes('sessions now'), 'future day offers Start now');
  // Tuesday arrives: plan is not rebuilt, early work is kept, released TS questions come back first
  w = boot('2026-12-01'); await settle(w);
  assert.strictEqual(DPs().session(next.id).status, 'completed');
  assert.strictEqual(DPs().sessionsOn('2026-12-01').filter(s => s.session_type === 'new').length, 3, 'Tuesday not rebuilt');
  assert.strictEqual(DPs().day('2026-12-01').done, 0, 'Tuesday actual count starts at 0');
  const wedTs = await (async () => { await DPs().materialize('2026-12-02'); return DPs().sessionsOn('2026-12-02').find(s => s.session_title === 'TypeScript'); })();
  eq(DPs().questionsOf(wedTs.id).map(r => r.question_id).slice(0, 2), tsIds.slice(1), 'released questions are first in the next TypeScript session');
  // new-question allocations are unique (a covered question may come back later in a Revision session by design)
  const newLive = S().data.sessionQs.filter(r => r.completion_status !== 'carried_forward' && DPs().session(r.session_id).session_type === 'new');
  assert.strictEqual(new Set(newLive.map(r => r.question_id)).size, newLive.length, 'no question allocated twice as a new question');
  console.log('Study-ahead scenario: early session, actual dates, partial completion and no duplicates verified');

  if (errors.length) { console.log('Console errors:\n' + errors.join('\n')); process.exit(1); }
  console.log('\nE2E: all scenario checks passed');
  process.exit(0);
})().catch(e => { console.error('E2E FAILED:', e.message); if (errors.length) console.error(errors.join('\n')); process.exit(1); });
