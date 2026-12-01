/* LearnService: three separate learning activities (planned, revision, challenge), the daily random challenge,
   XP ledger, levels, streaks, achievements and daily missions. Everything is computed from stored records.
   Loaded after services.js. Uses the same backends (Supabase or local) through S.backend. */
(function (root) {
  'use strict';
  var S = root.Services, P = root.Planner, D = P.date, TOPICS = P.TOPICS;
  var Q = S.Questions, PR = S.Progress, RV = S.Revisions, DP = S.DayPlanner, H = S.History;

  /* ---------- configuration (edit here) ---------- */
  var CONFIG = {
    xp: { new_question: 10, revision: 5, challenge_question: 5, challenge_bonus: 25, daily_targets_bonus: 20, revision_target_bonus: 15 },
    levels: [[0, 'Beginner'], [100, 'Learner'], [300, 'Consistent Learner'], [700, 'Problem Solver'], [1300, 'Interview Ready'], [2200, 'Expert']],
    challenge: { size: 5, split: { js: 2, ts: 1, ng: 2 } },
    cycle: 'main'
  };
  var ACH = [
    ['first_question', '1', 'First Question Completed', 'Practise your first question.', function (s) { return s.covered >= 1; }],
    ['q10', '10', '10 Questions Completed', 'Cover 10 unique questions.', function (s) { return s.covered >= 10; }],
    ['q50', '50', '50 Questions Completed', 'Cover 50 unique questions.', function (s) { return s.covered >= 50; }],
    ['q100', '100', '100 Questions Completed', 'Cover 100 unique questions.', function (s) { return s.covered >= 100; }],
    ['js_milestone', 'JS', 'JavaScript Milestone', 'Cover 50 of 100 JavaScript questions.', function (s) { return s.topic.js >= 50; }],
    ['ts_milestone', 'TS', 'TypeScript Milestone', 'Cover 28 of 55 TypeScript questions.', function (s) { return s.topic.ts >= 28; }],
    ['ng_milestone', 'NG', 'Angular Milestone', 'Cover 60 of 120 Angular questions.', function (s) { return s.topic.ng >= 60; }],
    ['first_revision', 'R1', 'First Revision Completed', 'Complete your first revision.', function (s) { return s.revisions >= 1; }],
    ['streak7', '7d', '7-Day Streak', 'Learn 7 days in a row.', function (s) { return s.longest >= 7; }],
    ['streak15', '15d', '15-Day Streak', 'Learn 15 days in a row.', function (s) { return s.longest >= 15; }],
    ['streak30', '30d', '30-Day Streak', 'Learn 30 days in a row.', function (s) { return s.longest >= 30; }],
    ['first_challenge', 'C1', 'First Random Challenge', 'Finish a daily random challenge.', function (s) { return s.challenges >= 1; }],
    ['challenges10', 'C10', '10 Random Challenges', 'Finish 10 daily random challenges.', function (s) { return s.challenges >= 10; }],
    ['all_covered', '275', 'All Questions Covered', 'Cover all 275 questions.', function (s) { return s.covered >= s.total; }],
    ['all_confident', 'Max', 'All Questions Confident', 'Mark all 275 questions Confident.', function (s) { return s.confident >= s.total; }]
  ];

  var L = S.Learn = { CONFIG: CONFIG, ACHIEVEMENTS: ACH };
  function data() { return S.data; }
  function nowIso() { return new Date().toISOString(); }
  function dateOf(iso) { return iso ? D.toStr(new Date(iso)) : null; }   // local calendar date of a timestamp
  L.available = function () { return !!(S.backend && S.backend.learnReady !== false); };

  /* ---------- activities: learning_activity rows + older history rows that pre-date it ---------- */
  L.activities = function () {
    var linked = {}, out = [];
    data().activity.forEach(function (a) { if (a.history_id) linked[a.history_id] = true; var q = Q.get(a.question_id); if (q) out.push({ date: a.actual_completion_date, type: a.activity_type, topic: q.topic, qid: a.question_id, conf: a.confidence_rating, xp: a.xp_awarded || 0, newCoverage: !!a.new_coverage, status: a.status, row: a }); });
    data().history.forEach(function (h) {
      if (linked[h.id]) return; var q = Q.get(h.question_id); if (!q) return;
      out.push({ date: h.practice_date, type: h.practice_type === 'new' ? 'planned' : h.practice_type, topic: q.topic, qid: h.question_id, conf: h.confidence_rating, xp: 0, newCoverage: h.practice_type === 'new', status: 'completed', legacy: true, row: h });
    });
    return out;
  };
  /* New questions first covered through the Random Challenge (on a date, or all time). They count toward coverage once. */
  L.challengeCovered = function (date) {
    var seen = {}; data().activity.forEach(function (a) { if (a.activity_type === 'challenge' && a.new_coverage && (!date || a.actual_completion_date === date)) seen[a.question_id] = true; });
    return Object.keys(seen).length;
  };
  L.activitiesOn = function (date) { return L.activities().filter(function (a) { return a.date === date; }); };
  /* Unique new questions per topic first covered on a date (never inflated by repeats). */
  L.newByTopic = function (date) {
    var seen = {}, out = { js: 0, ts: 0, ng: 0, total: 0 };
    data().history.forEach(function (h) { if (h.practice_date === date && h.practice_type === 'new' && !seen[h.question_id]) { seen[h.question_id] = true; var q = Q.get(h.question_id); if (q) { out[q.topic]++; out.total++; } } });
    return out;
  };

  /* ---------- XP ledger ---------- */
  L.totalXp = function () { return data().xp.reduce(function (a, t) { return a + (+t.xp_amount || 0); }, 0); };
  L.xpOn = function (date) { return data().xp.filter(function (t) { return t.award_date === date; }).reduce(function (a, t) { return a + (+t.xp_amount || 0); }, 0); };
  L.hasAward = function (key) { return data().xp.some(function (t) { return t.award_key === key; }); };
  function award(key, amount, type, activityId) {
    if (!key || !amount || L.hasAward(key)) return Promise.resolve(0);
    return S.backend.insert('xp_transactions', [{ award_key: key, xp_amount: amount, activity_type: type, activity_id: activityId || null, award_date: D.today() }])
      .then(function () { return S.refresh(); }).then(function () { return amount; });
  }
  L.level = function (xp) {
    xp = xp == null ? L.totalXp() : xp; var lv = CONFIG.levels, i = 0;
    while (i + 1 < lv.length && xp >= lv[i + 1][0]) i++;
    var next = lv[i + 1] || null, base = lv[i][0];
    return { level: i + 1, name: lv[i][1], xp: xp, base: base, next: next ? next[0] : null, nextName: next ? next[1] : null,
      pct: next ? (xp - base) / (next[0] - base) * 100 : 100, toNext: next ? next[0] - xp : 0 };
  };

  /* ---------- streaks (a day counts only with a real completion target, never for opening the app) ---------- */
  var QUALIFY = /^(targets|revtarget|chbonus):/;
  L.qualifyingDates = function () { var d = {}; data().xp.forEach(function (t) { if (QUALIFY.test(t.award_key)) d[t.award_date] = true; }); return d; };
  L.qualifies = function (date) { return !!L.qualifyingDates()[date]; };
  function streakFrom(set, today) {
    var d = set[today] ? today : D.addDays(today, -1), n = 0;
    while (set[d]) { n++; d = D.addDays(d, -1); }
    return n;
  }
  function longest(set) {
    var dates = Object.keys(set).sort(), best = 0, run = 0, prev = null;
    dates.forEach(function (d) { run = prev && D.addDays(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; });
    return best;
  }
  L.streak = function () { var set = L.qualifyingDates(); return { current: streakFrom(set, D.today()), longest: longest(set), today: !!set[D.today()] }; };
  L.revisionStreak = function () {
    var set = {}; L.activities().forEach(function (a) { if (a.type === 'revision') set[a.date] = true; });
    return { current: streakFrom(set, D.today()), longest: longest(set) };
  };

  /* ---------- daily random challenge ---------- */
  L.challengeOn = function (date) { return data().challenges.filter(function (c) { return c.challenge_date === date; })[0] || null; };
  L.challengeQs = function (cid) { return data().challengeQs.filter(function (q) { return q.challenge_id === cid; }).sort(function (a, b) { return a.display_order - b.display_order; }); };
  L.challengeIds = function (date) { var c = L.challengeOn(date); return c ? L.challengeQs(c.id).map(function (q) { return q.question_id; }) : []; };
  function shuffle(a, rand) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  /* Random, no duplicates, never a question in the same day's planned sessions; only questions not yet covered,
     2 JS / 1 TS / 2 Angular; a topic's empty slots move to other topics. Fewer than 5 only when fewer remain uncovered. */
  L.pickChallenge = function (date, rand) {
    rand = rand || Math.random;
    var planned = DP.allocatedOn(date), size = CONFIG.challenge.size, need = {}, pools = {}, picked = [];
    TOPICS.forEach(function (t) {
      need[t] = CONFIG.challenge.split[t] || 0;
      var all = Q.byTopic(t).filter(function (q) { return !planned[q.id]; }).map(function (q) { return q.id; });
      pools[t] = { fresh: shuffle(all.filter(function (id) { return !PR.isDone(id); }), rand), old: shuffle(all.filter(function (id) { return PR.isDone(id); }), rand) };
    });
    TOPICS.forEach(function (t) { while (need[t] > 0 && pools[t].fresh.length) { picked.push(pools[t].fresh.shift()); need[t]--; } });
    // only questions not yet covered (Not started / Learning); never practised or confident ones
    ['fresh'].forEach(function (k) {
      var guard = 0;
      while (picked.length < size && TOPICS.some(function (t) { return pools[t][k].length; }) && guard++ < 50)
        shuffle(TOPICS, rand).forEach(function (t) { if (picked.length < size && pools[t][k].length) picked.push(pools[t][k].shift()); });
    });
    return shuffle(picked, rand);
  };
  L.ensureChallenge = function (date) {
    date = date || D.today();
    if (!L.available() || L.challengeOn(date)) return Promise.resolve(null);
    var ids = L.pickChallenge(date);
    if (!ids.length) return Promise.resolve(null);
    return S.backend.insert('random_challenges', [{ challenge_date: date, preparation_cycle_id: CONFIG.cycle, question_count: ids.length, status: 'not_started' }])
      .then(function (r) {
        var cid = r[0].id;
        return S.backend.insert('random_challenge_questions', ids.map(function (id, i) { return { challenge_id: cid, question_id: id, display_order: i + 1, completion_status: 'pending' }; }));
      }).then(S.refresh);
  };
  L.challengeStats = function (c) {
    if (!c) return null;
    var qs = L.challengeQs(c.id), done = qs.filter(function (q) { return q.completion_status !== 'pending'; }).length;
    return { total: qs.length, done: done, pending: qs.length - done, pct: qs.length ? done / qs.length * 100 : 0, xp: qs.length * CONFIG.xp.challenge_question + CONFIG.xp.challenge_bonus,
      earned: data().xp.filter(function (t) { return t.award_key.indexOf('ch:' + c.id + ':') === 0 || t.award_key === 'chbonus:' + c.id; }).reduce(function (a, t) { return a + t.xp_amount; }, 0) };
  };
  L.startChallenge = function (c) {
    if (c.started_at) return Promise.resolve();
    return S.backend.update('random_challenges', c.id, { started_at: nowIso(), status: 'in_progress' }).then(S.refresh);
  };

  /* ---------- explicit completions (the only way to earn XP) ---------- */
  /* Wrap Progress.record so every recorded attempt is logged once as a typed learning activity. */
  var origRecord = PR.record;
  PR.record = function (qid, confidence, opts) {
    opts = opts || {};
    var wasDone = PR.isDone(qid), pending = RV.pendingFor(qid), today = D.today();
    var type = opts.type || (wasDone ? 'revision' : 'new');
    var startedAt = opts.startedAt || new Date(Date.now() - Math.max(1, opts.duration || 1) * 60000).toISOString();
    return origRecord.call(PR, qid, confidence, opts).then(function () {
      if (!L.available()) return null;
      return logActivity({ qid: qid, confidence: +confidence, type: type, pending: pending, today: today, activity: opts.activity,
        challengeId: opts.challengeId, startedAt: startedAt, needsPractice: !!opts.needsPractice });
    });
  };
  function logActivity(i) {
    var kind = i.activity || (i.type === 'new' ? 'planned' : i.type === 'challenge' ? 'challenge' : 'revision');
    var hist = H.forQuestion(i.qid).slice(-1)[0] || null;
    var ssq = kind === 'planned' ? data().sessionQs.filter(function (q) { return q.question_id === i.qid && q.completion_status === 'completed'; })
      .sort(function (a, b) { return (a.completed_at || '') < (b.completed_at || '') ? 1 : -1; })[0] : null;
    var sess = ssq ? DP.session(ssq.session_id) : null;
    var revDue = kind === 'revision' && i.pending && i.pending.revision_date <= i.today;
    var key = null, amount = 0;
    if (kind === 'planned' && i.type === 'new') { key = 'new:' + i.qid; amount = CONFIG.xp.new_question; }
    else if (kind === 'revision' && revDue) { key = 'rev:' + i.pending.id; amount = CONFIG.xp.revision; }
    else if (kind === 'challenge' && i.challengeId) { key = 'ch:' + i.challengeId + ':' + i.qid; amount = CONFIG.xp.challenge_question; }
    if (key && L.hasAward(key)) amount = 0;   // never twice for the same record
    var row = { preparation_cycle_id: CONFIG.cycle, question_id: i.qid, activity_type: kind, session_id: sess ? sess.id : null,
      revision_id: kind === 'revision' && i.pending ? i.pending.id : null, challenge_id: i.challengeId || null, history_id: hist ? hist.id : null,
      scheduled_date: kind === 'revision' && i.pending ? i.pending.revision_date : sess ? sess.session_date : i.today,
      actual_completion_date: i.today, started_at: i.startedAt, completed_at: nowIso(), status: i.needsPractice ? 'needs_practice' : 'completed',
      confidence_rating: i.confidence, new_coverage: i.type === 'new', xp_awarded: amount };
    // a revision record can be completed only once (also enforced by a unique index)
    if (row.revision_id && data().activity.some(function (a) { return a.revision_id === row.revision_id; })) row.revision_id = null;
    var gained = 0;
    return S.backend.insert('learning_activity', [row]).then(function (r) {
      return award(amount ? key : null, amount, kind, r[0].id);
    }).then(function (x) {
      gained += x;
      return checkBonuses(i.today, kind === 'revision' && revDue);
    }).then(function (x) { gained += x; return L.afterChange(gained); });
  }
  function checkBonuses(date, dueRevisionDone) {
    var gained = 0, st = S.data.settings, tg = P.targets(st), n = L.newByTopic(date), chain = Promise.resolve();
    var any = TOPICS.some(function (t) { return tg[t] > 0; });
    if (any && TOPICS.every(function (t) { return n[t] >= tg[t]; })) chain = chain.then(function () { return award('targets:' + date, CONFIG.xp.daily_targets_bonus, 'bonus'); }).then(function (x) { gained += x; });
    if (dueRevisionDone && RV.due(date).length === 0) chain = chain.then(function () { return award('revtarget:' + date, CONFIG.xp.revision_target_bonus, 'bonus'); }).then(function (x) { gained += x; });
    return chain.then(function () { return gained; });
  }
  /* Complete a revision (one attempt, saved separately). */
  L.completeRevision = function (qid, confidence, opts) {
    opts = opts || {};
    var c = opts.needsPractice ? Math.min(+confidence || 2, 2) : +confidence;
    return PR.record(qid, c, { type: 'revision', activity: 'revision', duration: opts.duration, startedAt: opts.startedAt, needsPractice: !!opts.needsPractice })
      .then(function () { return opts.needsPractice ? backTomorrow(qid) : null; });
  };
  /* "Needs more practice": the attempt is saved and the question comes back tomorrow. */
  function backTomorrow(qid) {
    var t = D.addDays(D.today(), 1), p = RV.pendingFor(qid);
    return p && p.revision_date <= t ? Promise.resolve() : RV.schedule(qid, t);
  }
  /* Complete one challenge question. Already-covered questions are recorded as 'challenge' attempts (no new coverage). */
  L.completeChallengeQ = function (c, cq, confidence, opts) {
    opts = opts || {};
    if (cq.completion_status !== 'pending') return Promise.resolve(false);
    var conf = opts.needsImprovement ? Math.min(+confidence || 2, 2) : +confidence;
    var type = PR.isDone(cq.question_id) ? 'challenge' : 'new';
    var startChain = c.started_at ? Promise.resolve() : L.startChallenge(c);
    return startChain.then(function () {
      return S.backend.update('random_challenge_questions', cq.id, { completion_status: opts.needsImprovement ? 'needs_improvement' : 'completed', confidence_level: conf, completed_at: nowIso(), started_at: opts.startedAt || null });
    }).then(S.refresh).then(function () {
      return PR.record(cq.question_id, conf, { type: type, activity: 'challenge', challengeId: c.id, duration: opts.duration, startedAt: opts.startedAt, needsPractice: !!opts.needsImprovement });
    }).then(function () { return opts.needsImprovement ? backTomorrow(cq.question_id) : null; }).then(function () {
      var cur = data().challenges.filter(function (x) { return x.id === c.id; })[0], st = L.challengeStats(cur);
      if (st.pending > 0 || cur.status === 'completed') return false;
      return S.backend.update('random_challenges', c.id, { status: 'completed', completed_at: nowIso() }).then(S.refresh)
        .then(function () { return award('chbonus:' + c.id, CONFIG.xp.challenge_bonus, 'challenge'); })
        .then(function (x) { return L.afterChange(x); }).then(function () { return true; });
    });
  };

  /* ---------- profile, achievements, celebrations ---------- */
  L.stats = function () {
    var c = S.Analytics.counts(), topic = {};
    TOPICS.forEach(function (t) { topic[t] = S.Analytics.counts(t).practised; });
    var st = L.streak();
    return { total: c.total, covered: c.practised, confident: c.confident, topic: topic, longest: st.longest, current: st.current,
      revisions: L.activities().filter(function (a) { return a.type === 'revision'; }).length,
      challenges: data().challenges.filter(function (x) { return x.status === 'completed'; }).length };
  };
  L.unlocked = function () { var u = {}; data().achievements.forEach(function (a) { u[a.achievement_code] = a.unlocked_at; }); return u; };
  L.afterChange = function (gained) {
    if (!L.available()) return Promise.resolve();
    var before = data().gamification, s = L.stats(), lv = L.level(), have = L.unlocked();
    var fresh = ACH.filter(function (a) { return !have[a[0]] && a[4](s); });
    var chain = fresh.length ? S.backend.insert('user_achievements', fresh.map(function (a) { return { achievement_code: a[0], unlocked_at: nowIso() }; })) : Promise.resolve();
    var last = Object.keys(L.qualifyingDates()).sort().pop() || null;
    var row = { total_xp: lv.xp, current_level: lv.level, current_streak: s.current, longest_streak: s.longest, last_activity_date: last };
    var same = before && ['total_xp', 'current_level', 'current_streak', 'longest_streak', 'last_activity_date'].every(function (k) { return before[k] === row[k]; });
    return chain.then(function () { return same ? null : S.backend.upsert('user_gamification', row); }).then(S.refresh).then(function () {
      var events = [];
      if (gained) events.push({ kind: 'xp', text: '+' + gained + ' XP' });
      if (before && lv.level > before.current_level) events.push({ kind: 'level', text: 'Level up! Level ' + lv.level + ' · ' + lv.name });
      fresh.forEach(function (a) { events.push({ kind: 'badge', icon: a[1], text: 'Achievement unlocked: ' + a[2] }); });
      if (events.length && S.onCelebrate) S.onCelebrate(events);
    });
  };

  /* ---------- daily missions (refresh by local calendar date) ---------- */
  L.missions = function (date) {
    date = date || D.today();
    var st = S.data.settings, tg = P.targets(st), n = L.newByTopic(date), out = [];
    var studyDay = P.dayType(st, date) === 'study';
    TOPICS.forEach(function (t) { if (tg[t] > 0 && studyDay) out.push({ id: t, icon: t, text: 'Complete ' + tg[t] + ' ' + S.TOPIC_META[t].name + ' questions', done: n[t], target: tg[t], ok: n[t] >= tg[t], href: '#/planner' }); });
    var r = L.revisionToday(date);
    // Explain what revision is and what is (or is not) in it today
    var up = RV.categories(date).upcoming, sub;
    if (r.total) sub = r.pending ? r.pending + ' question' + (r.pending === 1 ? '' : 's') + ' you practised before ' + (r.pending === 1 ? 'is' : 'are') + ' due to be recalled from memory today. Tap to start.' : 'All revisions due today are done.';
    else if (up.length) {
      var nd = up[0].revision_date, cnt = up.filter(function (x) { return x.revision_date === nd; }).length;
      sub = 'Nothing due today. Next: ' + cnt + ' question' + (cnt === 1 ? '' : 's') + ' on ' + D.parse(nd).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) + ' (' + up.length + ' scheduled in total).';
    } else sub = RV.previousDayMode() ? 'Nothing to revise yet. Everything you cover today comes back here tomorrow for one revision.' : 'Nothing to revise yet. Each question you practise comes back here 1–15 days later, sooner when your confidence is low.';
    if (r.total && r.pending && RV.previousDayMode()) sub = r.pending + ' question' + (r.pending === 1 ? '' : 's') + ' from your previous study day' + (r.pending === 1 ? '' : 's') + ' to revise once. Tap to start.';
    out.push({ id: 'rev', icon: 'rev', text: r.total ? 'Revise ' + r.total + ' previously practised question' + (r.total === 1 ? '' : 's') : 'Revision: nothing due today', sub: sub,
      done: r.completed, target: r.total, ok: r.total > 0 && r.pending === 0, href: r.total ? '#/revise' : '#/revisions', none: !r.total });
    var c = L.challengeOn(date), cs = L.challengeStats(c);
    out.push({ id: 'ch', icon: 'ch', text: 'Complete the 5-question random challenge', done: cs ? cs.done : 0, target: cs ? cs.total : CONFIG.challenge.size, ok: !!(c && c.status === 'completed'), href: '#/challenge' });
    return out;
  };
  /* Revisions for today: still due (incl. overdue/missed) + completed today. */
  L.revisionToday = function (date) {
    date = date || D.today();
    var cat = RV.categories(date), pending = cat.missed.length + cat.overdue.length + cat.dueToday.length;
    var completed = L.activities().filter(function (a) { return a.type === 'revision' && a.date === date; }).length;
    var total = pending + completed;
    return { total: total, completed: completed, pending: pending, overdue: cat.overdue.length, missed: cat.missed.length, dueToday: cat.dueToday.length,
      upcoming: cat.upcoming.length, pct: total ? completed / total * 100 : null };
  };
  L.topicRevision = function () {
    var out = {}; TOPICS.forEach(function (t) { out[t] = { count: 0, sum: 0 }; });
    L.activities().forEach(function (a) { if (a.type === 'revision' && a.conf) { out[a.topic].count++; out[a.topic].sum += a.conf; } });
    TOPICS.forEach(function (t) { out[t].avg = out[t].count ? out[t].sum / out[t].count : null; });
    return out;
  };

  /* ---------- date-wise tracker and chart series (actual completion dates) ---------- */
  L.dayRow = function (date) {
    var acts = L.activitiesOn(date), n = L.newByTopic(date), info = DP.day(date);
    var row = { date: date, newJs: n.js, newTs: n.ts, newNg: n.ng, newUnique: n.total,
      planned: acts.filter(function (a) { return a.type === 'planned'; }).length,
      revision: acts.filter(function (a) { return a.type === 'revision'; }).length,
      challenge: acts.filter(function (a) { return a.type === 'challenge'; }).length,
      sessions: data().sessions.filter(function (s) { return s.completed_on === date && s.status === 'completed'; }).length,
      target: info.target, achievement: info.pct, xp: L.xpOn(date), minutes: H.minutesOn(date), streak: L.qualifies(date) };
    row.newChallenge = L.challengeCovered(date); row.newPlanned = Math.max(0, row.newUnique - row.newChallenge);
    row.total = row.planned + row.revision + row.challenge;
    return row;
  };
  L.firstDate = function () {
    var d = null; L.activities().forEach(function (a) { if (!d || a.date < d) d = a.date; });
    data().sessions.forEach(function (s) { if (s.completed_on && (!d || s.completed_on < d)) d = s.completed_on; });
    return d;
  };
  L.range = function (n) {
    var today = D.today(), start = n === 'all' ? (L.firstDate() || today) : D.addDays(today, -(n - 1));
    if (start > today) start = today;
    var out = [], d = start; while (d <= today) { out.push(L.dayRow(d)); d = D.addDays(d, 1); }
    return out;
  };
  /* Group daily rows by week (Mon) or month. */
  L.bucket = function (rows, by) {
    if (by === 'day') return rows;
    var map = {}, order = [];
    rows.forEach(function (r) {
      var k = by === 'week' ? D.weekStart(r.date) : r.date.slice(0, 7);
      if (!map[k]) { map[k] = { date: k, label: k }; order.push(k); }
      Object.keys(r).forEach(function (f) { if (typeof r[f] === 'number') map[k][f] = (map[k][f] || 0) + r[f]; });
    });
    return order.map(function (k) { return map[k]; });
  };

  /* ---------- hook into the daily cycle ---------- */
  var origEnsure = DP.ensureToday;
  DP.ensureToday = function () {
    return origEnsure.call(DP).then(function () { return L.ensureChallenge(D.today()); }).then(function () { return L.afterChange(0); });
  };
})(this);
