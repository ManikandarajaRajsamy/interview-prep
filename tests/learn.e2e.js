// Acceptance test for the revision engine, daily random challenge, separate activity tracking and gamification.
// Runs the real page in jsdom (local mode) with a controllable clock. Usage: node tests/learn.e2e.js
const { JSDOM } = require('jsdom'); const fs = require('fs'); const path = require('path'); const assert = require('assert');
const SITE = path.join(__dirname, '..');
const CLASSIC = { settings: { study_start_time: '07:00', daily_duration_minutes: 120, javascript_daily_target: 5, typescript_daily_target: 3, angular_daily_target: 6, study_days: [1, 2, 3, 4, 5, 6], weekly_review_day: 0, revision_settings: { intervals: { 1: 1, 2: 2, 3: 3, 4: 7, 5: 15 }, revision_minutes: 30, max_revisions_per_day: 10, review_day_max_revisions: 25, mode: 'spaced', plan_version: 3 } } };
let storage = { 'prep-db-v1': JSON.stringify(CLASSIC) }; let errors = [];
function boot(dateStr, hour) {
  const html = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8')
    .replace(/<script src="([^"]+)"><\/script>/g, (m, src) => '<script>' + fs.readFileSync(path.join(SITE, src), 'utf8').replace(/<\/script>/g, '<\\/script>') + '</script>');
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.test/interview-prep/', pretendToBeVisual: true,
    beforeParse(w) {
      const [y, m, d] = dateStr.split('-').map(Number); const fixed = new Date(y, m - 1, d, hour || 9, 0, 0).getTime();
      const Real = w.Date; const offset = fixed - Real.now();
      class FakeDate extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + offset); } static now() { return Real.now() + offset; } }
      w.Date = FakeDate;
      Object.defineProperty(w, 'localStorage', { value: { getItem: k => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); }, removeItem: k => { delete storage[k]; } } });
      w.confirm = () => true; w.scrollTo = () => {};
      w.console.error = (...a) => { errors.push(a.map(String).join(' ')); };
      w.addEventListener('error', e => errors.push('window error: ' + e.message));
    } });
  return dom.window;
}
const tick = () => new Promise(r => setTimeout(r, 30));
async function settle(w) { for (let i = 0; i < 60; i++) { await tick(); if (w.Services.data && !w.document.querySelector('.loading')) return; } throw new Error('app did not load'); }
async function go(w, h) { w.location.hash = h; await tick(); await tick(); }
const text = w => w.document.getElementById('main').textContent;
const ok = (c, m) => { assert.ok(c, m); console.log('  ✓ ' + m); };

(async () => {
  console.log('Day 1 — Monday 2026-11-30');
  let w = boot('2026-11-30'); await settle(w);
  let S = w.Services, L = S.Learn, today = '2026-11-30';
  const revSess = () => S.DayPlanner.sessionsOn(today).find(s => s.session_type === 'revision');

  // Practise one question per topic -> revision generated for each, with the configured interval
  await S.Progress.record('js-1', 1, { duration: 3 });
  await S.Progress.record('ts-1', 2, { duration: 3 });
  await S.Progress.record('ng-1', 4, { duration: 3 });
  const pend = id => S.Revisions.pendingFor(id);
  ok(pend('js-1') && pend('js-1').revision_date === '2026-12-01', 'JavaScript practice generates a revision (conf 1 → next day)');
  ok(pend('ts-1') && pend('ts-1').revision_date === '2026-12-02', 'TypeScript practice generates a revision (conf 2 → 2 days)');
  ok(pend('ng-1') && pend('ng-1').revision_date === '2026-12-07', 'Angular practice generates a revision (conf 4 → 7 days)');
  ok(pend('js-1').source_practice_history_id && pend('js-1').confidence_level === 1, 'revision links its source practice record and confidence');
  ok(S.Progress.get('js-2').attempt_count === 0 && !pend('js-2'), 'opening/not practising a question creates no revision');
  ok(S.data.activity.filter(a => a.activity_type === 'planned').length === 3, '3 planned-learning activities recorded');
  ok(L.totalXp() === 30, '3 new questions → 30 XP');

  // Repeat practice: no extra XP, no extra coverage
  await S.Progress.record('js-1', 1, { duration: 1 });
  ok(L.totalXp() === 30, 'repeated attempt on a non-due revision awards no XP');
  ok(S.Analytics.counts().practised === 3, 'repeat attempt does not inflate unique coverage');

  // Daily random challenge
  const ch = L.challengeOn(today), ids = L.challengeIds(today), planned = S.DayPlanner.allocatedOn(today);
  ok(ch && ids.length === 5, 'a 5-question challenge exists for today');
  ok(new Set(ids).size === 5, 'no duplicate questions in the challenge');
  ok(ids.every(id => !planned[id]), 'challenge does not overlap today’s planned sessions');
  const split = { js: 0, ts: 0, ng: 0 }; ids.forEach(id => split[S.Questions.get(id).topic]++);
  ok(split.js === 2 && split.ts === 1 && split.ng === 2, 'challenge split 2 JS / 1 TS / 2 Angular');
  ok(ids.every(id => !S.Progress.isDone(id)), 'challenge uses only questions not yet covered');

  // Refresh → same challenge
  w = boot(today); await settle(w); S = w.Services; L = S.Learn;
  ok(JSON.stringify(L.challengeIds(today)) === JSON.stringify(ids), 'refresh keeps the same 5 challenge questions');
  ok(S.data.challenges.filter(c => c.challenge_date === today).length === 1, 'still exactly one challenge row for today');
  ok(pend('js-1') !== undefined && S.Revisions.pendingFor('js-1').revision_date === '2026-12-01', 'revision records persist after refresh');

  // Complete the challenge
  const xp0 = L.totalXp(), cov0 = S.Analytics.counts().practised;
  for (const cq of L.challengeQs(L.challengeOn(today).id)) await L.completeChallengeQ(L.challengeOn(today), S.data.challengeQs.find(x => x.id === cq.id), 3, { duration: 2 });
  const c1 = L.challengeOn(today);
  ok(c1.status === 'completed' && c1.completed_at, 'challenge marked completed with a timestamp');
  ok(L.totalXp() - xp0 === 5 * 5 + 25, 'challenge XP = 5×5 + 25 bonus');
  ok(S.Analytics.counts().practised === cov0 + 5, 'unpractised challenge questions count once toward coverage');
  ok(L.challengeCovered(today) === 5 && L.dayRow(today).newUnique === 8 && L.dayRow(today).newChallenge === 5, 'challenge-covered questions are included in the day’s new coverage (3 planned + 5 challenge)');
  ok(S.Analytics.pace().today === 8, 'pace counts challenge-covered questions');
  ok(S.data.activity.filter(a => a.activity_type === 'challenge').length === 5, 'challenge attempts tracked separately (5)');
  ids.forEach(id => assert.ok(S.Revisions.pendingFor(id), 'challenge question ' + id + ' gets a revision'));
  ok(true, 'every newly practised challenge question received a revision');
  // completing again is a no-op
  const xp1 = L.totalXp(); await L.completeChallengeQ(c1, L.challengeQs(c1.id)[0], 5); ok(L.totalXp() === xp1, 'completing a challenge question twice awards nothing');
  ok(L.streak().today && L.streak().current === 1, 'completing the challenge counts today toward the streak');
  const ach = Object.keys(L.unlocked());
  ok(ach.includes('first_question') && ach.includes('first_challenge'), 'achievements unlocked: first question, first challenge');

  // Screens render
  for (const h of ['#/', '#/planner', '#/challenge', '#/challenge/run', '#/revise', '#/revisions', '#/achievements', '#/analytics', '#/day/' + today, '#/history']) {
    await go(w, h); assert.ok(!/failed to load/.test(text(w)), 'screen ' + h);
  }
  await go(w, '#/'); ok(/Daily missions/.test(text(w)) && /Daily Random Challenge/.test(text(w)) && /Revision due today/.test(text(w)) && /Overall learning activity/.test(text(w)), 'dashboard shows missions, challenge, revision, graphs');
  ok(w.document.querySelector('.player') !== null, 'player bar (level, XP, streak) shown');

  console.log('Day 2 — Tuesday 2026-12-01');
  const achCount = S.data.achievements.length;
  w = boot('2026-12-01'); await settle(w); S = w.Services; L = S.Learn; today = '2026-12-01';
  ok(S.data.achievements.length === achCount, 'achievements are not unlocked (or celebrated) again on reload');
  const due = S.Revisions.due(today).map(r => r.question_id);
  ok(due.includes('js-1'), 'js-1 is due today');
  const rs = S.DayPlanner.sessionsOn(today).find(s => s.session_type === 'revision');
  ok(rs && S.DayPlanner.questionsOf(rs.id).some(q => q.question_id === 'js-1'), 'Revision session is not empty: it contains the due revision');
  // A revision scheduled into today after the day was built still appears (the old bug)
  await S.Revisions.schedule('ng-1', today); await S.DayPlanner.syncRevisionSession();
  ok(S.DayPlanner.questionsOf(rs.id).some(q => q.question_id === 'ng-1'), 'revision that becomes due later is added to today’s Revision session');
  const xpA = L.totalXp(), covA = S.Analytics.counts().practised;
  await L.completeRevision('js-1', 4, { duration: 2 });
  ok(S.Revisions.pendingFor('js-1').revision_date === '2026-12-08', 'completed revision gets the next date from the latest confidence (4 → 7 days)');
  ok(S.data.revisions.some(r => r.question_id === 'js-1' && r.revision_status === 'completed' && r.actual_completion_date === today && r.next_revision_date === '2026-12-08'), 'revision record stores completion date and next date');
  ok(L.totalXp() - xpA === 5, 'due revision → +5 XP');
  await L.completeRevision('ng-1', 2, { needsPractice: true, duration: 1 });
  ok(S.Revisions.pendingFor('ng-1').revision_date === '2026-12-02' && S.data.activity.some(a => a.question_id === 'ng-1' && a.status === 'needs_practice'), '"needs more practice" saves the attempt and brings it back tomorrow');
  ok(L.totalXp() - xpA === 5 + 5 + 15, 'all due revisions done → revision-target bonus +15');
  ok(S.Analytics.counts().practised === covA, 'revisions never change unique coverage');
  ok(L.revisionToday(today).completed === 2 && L.revisionToday(today).pending === 0, 'revision progress: 2 completed, 0 pending');
  const xpB = L.totalXp(); await L.completeRevision('js-1', 5); ok(L.totalXp() === xpB, 'revising a non-due question again awards no XP');

  // New challenge for a new date, still no overlap
  const ids2 = L.challengeIds(today), planned2 = S.DayPlanner.allocatedOn(today);
  ok(ids2.length === 5 && ids2.every(id => !planned2[id] && !S.Progress.isDone(id)) && JSON.stringify(ids2) !== JSON.stringify(ids), 'a new non-overlapping challenge is generated for the new date');

  // Complete tomorrow's planned session today → counted on the actual date
  await S.DayPlanner.materialize('2026-12-02');
  const wedJs = S.DayPlanner.sessionsOn('2026-12-02').find(s => s.session_title === 'JavaScript');
  const q0 = S.DayPlanner.questionsOf(wedJs.id)[0].question_id;
  await S.Progress.record(q0, 3, { duration: 2 });
  ok(L.dayRow(today).planned >= 1 && L.dayRow('2026-12-02').planned === 0, 'study-ahead is counted on the actual completion date, not the scheduled date');
  const rows = L.range(7), wk = L.bucket(L.range(14), 'week'), mo = L.bucket(L.range(60), 'month');
  ok(rows.length === 7 && wk.reduce((a, r) => a + r.total, 0) === L.range(14).reduce((a, r) => a + r.total, 0) && mo.length >= 1, 'daily / weekly / monthly series add up');
  const t30 = L.range(30), d1 = t30.find(r => r.date === '2026-11-30'), d2 = t30.find(r => r.date === today);
  console.log('  date-wise tracker:', JSON.stringify({ mon: { planned: d1.planned, revision: d1.revision, challenge: d1.challenge, total: d1.total, xp: d1.xp }, tue: { planned: d2.planned, revision: d2.revision, challenge: d2.challenge, total: d2.total, xp: d2.xp } }));
  ok(d1.challenge === 5 && d2.revision === 3, 'date-wise tracker keeps the three activities in separate columns');
  await go(w, '#/analytics'); ok(/Date-wise tracker/.test(text(w)) && /Daily learning activity/.test(text(w)), 'analytics shows activity graphs and the date-wise tracker');
  ok(S.data.xp.length === new Set(S.data.xp.map(t => t.award_key)).size, 'XP ledger has no duplicate awards');

  console.log('Sunday review day and a rest day — challenge every day');
  w = boot('2026-12-06'); await settle(w); S = w.Services; L = S.Learn;
  ok(w.Planner.dayType(S.data.settings, '2026-12-06') === 'review' && L.challengeIds('2026-12-06').length === 5, 'Sunday (weekly review day) has a 5-question challenge');
  ok(L.challengeIds('2026-12-06').every(id => !S.Progress.isDone(id) && !S.DayPlanner.allocatedOn('2026-12-06')[id]), 'review-day challenge: uncovered and not in that day’s sessions');
  await go(w, '#/'); ok(/Daily Random Challenge/.test(text(w)), 'challenge card shown on the review day');
  const st = JSON.parse(JSON.stringify(S.data.settings)); st.study_days = [2, 3, 4, 5, 6]; await S.Settings.save(st, true);   // Monday becomes a rest day
  w = boot('2026-12-07'); await settle(w); S = w.Services; L = S.Learn;
  ok(w.Planner.dayType(S.data.settings, '2026-12-07') === 'off' && L.challengeIds('2026-12-07').length === 5, 'rest day (no study sessions) still has a 5-question challenge');
  await go(w, '#/challenge'); ok(/Today’s 5 questions/.test(text(w)), 'challenge page works on a rest day');
  st.study_days = [1, 2, 3, 4, 5, 6]; await S.Settings.save(st, true);

  console.log('Day 10 — 2026-12-09 (missed revisions)');
  w = boot('2026-12-09'); await settle(w); S = w.Services; L = S.Learn;
  const cat = S.Revisions.categories('2026-12-09');
  ok(cat.missed.some(r => r.question_id === 'ts-1'), 'ts-1 (due 12-02, never done) is Missed after 7 days');
  ok(S.Revisions.due('2026-12-09').some(r => r.question_id === 'ts-1'), 'missed revisions still appear in the daily revision queue');
  ok(S.data.revisions.find(r => r.question_id === 'ts-1' && r.revision_status === 'pending'), 'an unfinished revision is never silently completed');
  ok(L.streak().current === 0 && L.streak().longest === 2, 'streak resets after missed days; longest streak kept (2)');
  await go(w, '#/revise'); ok(/Revise from memory/.test(text(w)), 'daily revision runner shows one question at a time');

  console.log('Pace status bar');
  await go(w, '#/'); ok(/No new questions in the last 7 days/.test(text(w)), 'pace bar after an idle week says so and shows the catch-up rate');
  for (const id of S.DayPlanner.questionsOf(S.DayPlanner.sessionsOn('2026-12-09').find(s => s.session_title === 'Angular').id).slice(0, 4).map(r => r.question_id)) await S.Progress.record(id, 3, { duration: 2 });
  const pace = S.Analytics.pace();
  ok(pace.avg > 0 && pace.paceFinish && pace.planFinish && typeof pace.diff === 'number', 'pace: average/day, projected finish, plan finish and days ahead/behind');
  await go(w, '#/history'); await go(w, '#/'); ok(/At your average pace/.test(text(w)) && /Plan finish/.test(text(w)), 'dashboard shows the pace status bar');
  await go(w, '#/planner'); ok(w.document.querySelector('.pace') !== null, 'Day Planner shows the pace status bar');

  console.log('Plan upgrade: study every day');
  const OLD = JSON.parse(JSON.stringify(CLASSIC)); delete OLD.settings.revision_settings.plan_version;
  storage = { 'prep-db-v1': JSON.stringify(OLD) };
  w = boot('2026-12-06'); await settle(w); S = w.Services;
  ok(JSON.stringify(S.data.settings.study_days) === '[0,1,2,3,4,5,6]' && S.data.settings.weekly_review_day === null, 'old default plan (Mon–Sat + Sunday review) is upgraded to every day');
  ok(w.Planner.dayType(S.data.settings, '2026-12-06') === 'study' && S.DayPlanner.sessionsOn('2026-12-06').filter(s => s.session_type === 'new').length === 3, 'Sunday now has JS / TS / Angular sessions');
  const CUSTOM = JSON.parse(JSON.stringify(OLD)); CUSTOM.settings.study_days = [1, 3, 5];
  storage = { 'prep-db-v1': JSON.stringify(CUSTOM) };
  w = boot('2026-12-06'); await settle(w); S = w.Services;
  ok(JSON.stringify(S.data.settings.study_days) === '[1,3,5]', 'a customised plan is left as the user set it');
  storage = {};
  w = boot('2026-12-06'); await settle(w); S = w.Services;
  ok(S.data.settings.study_days.length === 7 && S.DayPlanner.day('2026-12-06').target === 14, 'new users study every day (14 questions on Sunday too)');
  await go(w, '#/'); ok(/Practise your first question to see when you will finish/.test(text(w)), 'pace bar explains itself before any practice');
  ok(/Revision: nothing due today/.test(text(w)) && /comes back here tomorrow for one revision/.test(text(w)), 'revision mission explains what revision is when nothing is due');

  console.log('Previous-day revision (default)');
  storage = {};
  w = boot('2026-11-30'); await settle(w); S = w.Services;
  ok(S.Revisions.previousDayMode(), 'new users revise the previous day once');
  const mon = S.DayPlanner.sessionsOn('2026-11-30').filter(s => s.session_type === 'new').flatMap(s => S.DayPlanner.questionsOf(s.id).map(r => r.question_id));
  for (const [i, id] of mon.entries()) await S.Progress.record(id, (i % 5) + 1, { duration: 1 });
  ok(mon.every(id => S.Revisions.pendingFor(id).revision_date === '2026-12-01'), 'all 14 questions covered Monday are due Tuesday, whatever the confidence');
  w = boot('2026-12-01'); await settle(w); S = w.Services;
  const tueRev = S.DayPlanner.sessionsOn('2026-12-01').find(s => s.session_type === 'revision');
  ok(S.DayPlanner.questionsOf(tueRev.id).length === 14, 'Tuesday Revision session holds all 14 of Monday’s questions (no 10 cap)');
  await go(w, '#/planner'); ok(/Revise yesterday/.test(text(w)) && /0 of 14 questions revised/.test(text(w)), 'Day Planner shows “Revise yesterday first: 0 of 14”');
  ok(w.document.querySelector('.sessions .scard h4').textContent === 'Revision', 'Revision session is listed first in the Day Planner');
  for (const id of mon.slice(0, 10)) await S.Learn.completeRevision(id, 4, { duration: 1 });
  await S.Learn.completeRevision(mon[10], 2, { needsPractice: true, duration: 1 });
  ok(mon.slice(0, 10).every(id => !S.Revisions.pendingFor(id)), 'a completed revision is done once: nothing more scheduled');
  ok(S.Revisions.pendingFor(mon[10]).revision_date === '2026-12-02', '“Needs more practice” brings it back tomorrow');
  const tr = S.Revisions.dayTracker().find(r => r.date === '2026-11-30');
  ok(tr.covered === 14 && tr.revised === 11 && tr.pending === 3 && tr.status === 'partial', 'tracker: Monday 14 covered, 11 revised, 3 pending');
  await go(w, '#/revisions'); ok(/Previous-day revision tracker/.test(text(w)) && /Partly revised/.test(text(w)), 'Revision tracker shows the per-day table');
  w = boot('2026-12-02'); await settle(w); S = w.Services;
  const due3 = S.Revisions.due('2026-12-02').map(r => r.question_id);
  ok(mon.slice(11).every(id => due3.includes(id)) && due3.includes(mon[10]), 'unrevised questions carry forward (overdue) until revised');

  console.log('Existing user switches to previous-day revision');
  storage = { 'prep-db-v1': JSON.stringify(CLASSIC) };
  w = boot('2026-11-30'); await settle(w); S = w.Services;
  await S.Progress.record('ng-5', 5, { duration: 1 }); await S.Progress.record('ts-5', 4, { duration: 1 });
  ok(S.Revisions.pendingFor('ng-5').revision_date === '2026-12-15', 'old spaced rule: confidence 5 → 15 days');
  const db = JSON.parse(storage['prep-db-v1']); db.settings.revision_settings.plan_version = 2; delete db.settings.revision_settings.mode; storage['prep-db-v1'] = JSON.stringify(db);
  w = boot('2026-12-01'); await settle(w); S = w.Services;
  ok(S.Revisions.previousDayMode() && S.data.settings.revision_settings.plan_version === 3, 'saved plan switches to previous-day revision once');
  ok(S.Revisions.pendingFor('ng-5').revision_date === '2026-12-01' && S.Revisions.pendingFor('ts-5').revision_date === '2026-12-01', 'already-scheduled revisions move to the day after they were practised');
  ok(S.Revisions.due('2026-12-01').length === 2, 'so yesterday’s questions are due today');

  console.log('Practised but not ticked in the session (the real Monday case)');
  storage = {};
  w = boot('2026-11-30'); await settle(w); S = w.Services;
  const jsS = S.DayPlanner.sessionsOn('2026-11-30').find(s => s.session_title === 'JavaScript');
  const rowsJ = S.DayPlanner.questionsOf(jsS.id);
  for (const r of rowsJ) { await S.Progress.record(r.question_id, 4, { duration: 1 }); await S.backend.update('study_session_questions', r.id, { completion_status: 'pending', completed_at: null }); }
  await S.backend.update('study_sessions', jsS.id, { status: 'upcoming' }); await S.refresh();
  w = boot('2026-12-01'); await settle(w); S = w.Services;
  ok(S.DayPlanner.session(jsS.id).status === 'completed', 'at rollover, a session whose questions were all practised (from any screen) is Completed, not Missed');
  // already-missed data (as stored before this fix) is repaired on load
  for (const r of S.DayPlanner.questionsOf(jsS.id)) await S.backend.update('study_session_questions', r.id, { completion_status: 'carried_forward' });
  await S.backend.update('study_sessions', jsS.id, { status: 'missed' }); await S.refresh();
  w = boot('2026-12-01'); await settle(w); S = w.Services;
  ok(S.DayPlanner.session(jsS.id).status === 'completed' && S.DayPlanner.questionsOf(jsS.id).every(r => r.completion_status === 'completed'), 'wrongly-missed past sessions are repaired to Completed');
  ok(S.DayPlanner.session(jsS.id).completed_on === '2026-11-30', 'repaired session keeps its real completion date');

  console.log('Completed / Remaining screens and live status');
  storage = {};
  w = boot('2026-11-30'); await settle(w); S = w.Services;
  await go(w, '#/q/js-1'); await S.Progress.record('js-1', 4, { duration: 1 });
  const ring = () => w.document.querySelector('.livering');
  ok(ring() && /274/.test(ring().querySelector('.lr-btn').textContent) && /left/i.test(ring().querySelector('.lr-btn').textContent), 'progress circle shows the remaining count, updated right after completing a question');
  ring().querySelector('.lr-btn').click(); await tick(); await tick();
  ok(w.location.hash === '#/progress/remaining' && /Remaining questions/.test(text(w)) && /274/.test(text(w)), 'tapping the circle opens the Progress screen (Remaining tab)');
  ok(w.document.querySelectorAll('.qrow').length === 274, 'Remaining tab lists the 274 pending questions');
  await go(w, '#/progress/completed'); ok(/Completed questions/.test(text(w)) && w.document.querySelectorAll('.qrow').length === 1, 'Completed tab lists the 1 completed question');
  for (const h of ['#/', '#/planner', '#/revisions', '#/challenge', '#/analytics', '#/list/all']) { await go(w, h); assert.ok(ring() && /274/.test(ring().textContent), 'circle on ' + h); }
  ok(true, 'progress circle is on every screen');
  await go(w, '#/list/practised'); ok(/Completed questions/.test(text(w)) && /1 of 275 completed/.test(text(w)) && /Completed Mon, (30 Nov|Nov 30)/.test(text(w).replace(/s+/g, ' ')), 'Completed screen: count and completion date per question');
  ok(w.document.querySelectorAll('.qrow').length === 1, 'Completed screen lists only completed questions');
  await go(w, '#/list/remaining'); ok(/274 remaining/.test(text(w)) && /Planned today/.test(text(w)) && /Planned /.test(text(w)), 'Remaining screen: count and planned day per question');
  ok(w.document.querySelectorAll('.qrow').length === 274, 'Remaining screen lists only remaining questions');
  ok(/Completed/.test(w.document.getElementById('sidenav').textContent), 'sidebar has a Completed entry');

  if (errors.length) { console.log('Console errors:\n' + errors.join('\n')); process.exit(1); }
  console.log('\nLearn E2E: all acceptance checks passed');
  process.exit(0);
})().catch(e => { console.error('LEARN E2E FAILED:', e.message); if (errors.length) console.error(errors.join('\n')); process.exit(1); });
