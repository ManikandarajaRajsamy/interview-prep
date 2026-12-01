/* Application services. UI code talks only to these, never to a backend directly. */
(function (root) {
  'use strict';
  var P = root.Planner, D = P.date, TOPICS = P.TOPICS;
  var S = { data: null, backend: null, listeners: [] };
  root.Services = S;

  var TOPIC_META = {
    js: { id: 'js', name: 'JavaScript', color: '#d9731a', order: 1 },
    ts: { id: 'ts', name: 'TypeScript', color: '#1b7fa3', order: 2 },
    ng: { id: 'ng', name: 'Angular', color: '#7a4cc2', order: 3 }
  };
  var STATUS = ['NOT_STARTED', 'LEARNING', 'PRACTISED', 'CONFIDENT'];
  var STATUS_LABEL = { NOT_STARTED: 'Not started', LEARNING: 'Learning', PRACTISED: 'Practised', CONFIDENT: 'Confident' };
  var CONF_LABEL = { 1: 'Not familiar', 2: 'Need more preparation', 3: 'Understand the concept', 4: 'Can explain independently', 5: 'Fully confident' };

  /* ---------- centralized error handling ---------- */
  S.onError = function (err) { console.error(err); if (S.notify) S.notify('Something went wrong: ' + (err && err.message || err), true); };
  function guard(promise) { return promise.catch(function (e) { S.onError(e); throw e; }); }
  function changed() { S.listeners.forEach(function (f) { f(); }); }
  S.subscribe = function (f) { S.listeners.push(f); };

  /* ---------- AuthenticationService ---------- */
  var Auth = S.Auth = {
    client: null, user: null,
    configured: function () { var c = root.APP_CONFIG || {}; return !!(c.SUPABASE_URL && c.SUPABASE_ANON_KEY && root.supabase); },
    init: function () {
      if (!Auth.configured()) return Promise.resolve(null);
      if (Auth.client) return Auth.client.auth.getSession().then(function (r) { Auth.user = r.data.session ? r.data.session.user : null; return Auth.user; });
      var c = root.APP_CONFIG;
      Auth.client = root.supabase.createClient(c.SUPABASE_URL, c.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } });
      Auth.client.auth.onAuthStateChange(function (evt, session) {
        var was = Auth.user && Auth.user.id; Auth.user = session ? session.user : null;
        if ((Auth.user && Auth.user.id) !== was && S.onAuthChange) S.onAuthChange();
      });
      return Auth.client.auth.getSession().then(function (r) { Auth.user = r.data.session ? r.data.session.user : null; return Auth.user; });
    },
    redirectUrl: function () { return location.origin + location.pathname; },
    signInPassword: function (email, pw) { return Auth.client.auth.signInWithPassword({ email: email, password: pw }).then(chk); },
    signUp: function (email, pw) { return Auth.client.auth.signUp({ email: email, password: pw, options: { emailRedirectTo: Auth.redirectUrl() } }).then(chk); },
    /* Mobile number + password. The number is mapped to an internal login id (never shown, no email is sent). */
    phoneId: function (cc, num) { return 'm' + cc + num + '@phone.interview-prep.app'; },
    signInPhone: function (cc, num, pw) { return Auth.signInPassword(Auth.phoneId(cc, num), pw); },
    signUpPhone: function (cc, num, pw) {
      return Auth.client.auth.signUp({ email: Auth.phoneId(cc, num), password: pw, options: { data: { phone: '+' + cc + num, display_name: '+' + cc + num } } }).then(chk);
    },
    displayName: function () { var u = Auth.user || {}; return (u.user_metadata && u.user_metadata.phone) || u.email || 'user'; },

    signOut: function () { return Auth.client.auth.signOut().then(chk); }
  };
  function chk(r) { if (r.error) throw r.error; return r.data; }

  /* ---------- load ---------- */
  S.init = function () {
    if (Auth.user) {
      var ob = new root.Store.OptimisticBackend(new root.Store.SupabaseBackend(Auth.client, Auth.user.id), 'prep-cache:' + Auth.user.id);
      ob.onSyncState = function (n) { document.body.classList.toggle('syncing', n > 0); };
      ob.onSyncError = function (e) {
        console.error(e); if (S.notify) S.notify('Could not save a change (' + (e && e.message || e) + '). Reloading your data…', true);
        S.reload().then(function () { if (S.onLiveUpdate) S.onLiveUpdate(); });
      };
      S.backend = ob;
      var prepare = function () { return (S.data.settingsRow ? S.upgradePlan() : Settings.save(P.DEFAULT_SETTINGS, true)).then(function () { return Planner.ensureToday(); }); };
      if (ob.fromCache) {
        // Open instantly from the cached copy, then refresh from the server in the background.
        build(ob.snapshot());
        S.reload().then(prepare).then(function () { if (S.onLiveUpdate) S.onLiveUpdate(); }).catch(function () { /* already reported */ });
        return Promise.resolve();
      }
      return S.reload().then(prepare);
    }
    S.backend = new root.Store.LocalBackend();
    return S.reload().then(function () {
      return !S.data.settingsRow ? Settings.save(P.DEFAULT_SETTINGS, true) : S.upgradePlan();
    }).then(function () { return Planner.ensureToday(); });
  };
  /* Rebuild from the in-memory copy (instant) after a change; server sync happens in the background. */
  S.refresh = function () {
    if (S.backend && S.backend.snapshot) { build(S.backend.snapshot()); return Promise.resolve(); }
    return S.reload();
  };
  /* One-time upgrade: plans still on the old default (Mon–Sat + Sunday review) move to studying every day.
     Plans the user customised are left alone. Runs once (revision_settings.plan_version = 2). */
  S.upgradePlan = function () {
    var raw = S.data.settingsRow, rs = raw && raw.revision_settings || {};
    if (!raw || rs.plan_version >= 3) return Promise.resolve(false);
    var n = P.normalizeSettings(raw), chain = Promise.resolve();
    if (!(rs.plan_version >= 2)) {
      var days = (n.study_days || []).slice().sort().join(',');
      if (days === '1,2,3,4,5,6' && +raw.weekly_review_day === 0) { n.study_days = [0, 1, 2, 3, 4, 5, 6]; n.weekly_review_day = null; }
    }
    // v3: revise the previous day's questions once. Pending revisions move to the day after their last practice.
    n.revision_settings.mode = 'previous_day';
    S.data.revisions.filter(function (r) { return r.revision_status === 'pending'; }).forEach(function (r) {
      var last = S.data.history.filter(function (h) { return h.question_id === r.question_id; }).map(function (h) { return h.practice_date; }).sort().pop();
      var target = last ? D.addDays(last, 1) : r.revision_date;
      if (target < r.revision_date) chain = chain.then(function () { return S.backend.update('revision_schedule', r.id, { revision_date: target }); })
        .then(function () { return S.backend.upsertProgress({ question_id: r.question_id, next_revision_at: target }); });
    });
    n.revision_settings.plan_version = 3;
    return chain.then(function () { return Settings.save(n, true); }).then(function () { return true; });
  };
  S.reload = function () {
    return guard(S.backend.loadAll()).then(build);
  };
  function build(d) {
    {
      var data = { progress: {}, history: d.practice_history, revisions: d.revision_schedule, goals: d.daily_goals,
        sessions: d.study_sessions, sessionQs: d.study_session_questions, settingsRow: d.settings,
        // learning activity, gamification and daily challenge (migration 002; empty until used)
        activity: d.learning_activity || [], xp: d.xp_transactions || [], challenges: d.random_challenges || [],
        challengeQs: d.random_challenge_questions || [], achievements: d.user_achievements || [],
        gamification: (d.user_gamification || [])[0] || null };
      d.progress.forEach(function (r) { data.progress[r.question_id] = r; });
      data.history.sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; });
      data.settings = P.normalizeSettings(d.settings);
      S.data = data; changed();
    }
  }

  /* ---------- TopicsService ---------- */
  var Topics = S.Topics = {
    all: function () { return TOPICS.map(function (t) { var m = TOPIC_META[t]; return { id: t, name: m.name, color: m.color, total_questions: Questions.byTopic(t).length }; }); },
    get: function (t) { return TOPIC_META[t]; }
  };

  /* ---------- QuestionsService (content stays in js/questions.js, unchanged) ---------- */
  var QLIST = null, QBY = {};
  var Questions = S.Questions = {
    all: function () {
      if (!QLIST) {
        QLIST = root.DATA.map(function (d, i) {
          var notes = root.NOTES && root.NOTES[d[0]];
          var q = { id: d[0], topic: d[1], number: +d[0].split('-')[1], title: d[2], short: d[3], points: d[4], say: d[5],
            explain: notes || d[6] || [], trade: d[7], code: d[8], order: i, difficulty: difficultyOf(d) };
          QBY[q.id] = q; return q;
        });
      }
      return QLIST;
    },
    get: function (id) { Questions.all(); return QBY[id]; },
    byTopic: function (t) { return Questions.all().filter(function (q) { return q.topic === t; }); }
  };
  /* Difficulty is not in the source data, so it is derived: coding tasks are Hard,
     the first 30% of each topic (fundamentals) are Easy, the rest Medium. */
  function difficultyOf(d) {
    if (/^(write|implement|build|create|design)\b/i.test(d[2])) return 'Hard';
    var n = +d[0].split('-')[1], total = root.DATA.filter(function (x) { return x[1] === d[1]; }).length;
    return n <= Math.ceil(total * 0.3) ? 'Easy' : 'Medium';
  }

  /* ---------- ProgressService ---------- */
  var Progress = S.Progress = {
    get: function (qid) { return S.data.progress[qid] || root.Store.blankProgress(qid); },
    status: function (qid) { return Progress.get(qid).status; },
    isDone: function (qid) { var s = Progress.status(qid); return s === 'PRACTISED' || s === 'CONFIDENT'; },
    label: function (s) { return STATUS_LABEL[s]; }, confLabel: function (c) { return CONF_LABEL[c]; }, STATUS: STATUS,
    setLearning: function (qid) {
      return guard(S.backend.upsertProgress({ question_id: qid, status: 'LEARNING' })).then(S.refresh);
    },
    /* Records an explicit practice attempt (the only thing that increments attempt_count). */
    record: function (qid, confidence, opts) {
      opts = opts || {};
      var pr = Progress.get(qid), wasDone = Progress.isDone(qid);
      var type = opts.type || (wasDone ? 'revision' : 'new');
      var status = opts.status || (pr.status === 'CONFIDENT' && confidence >= 4 ? 'CONFIDENT' : 'PRACTISED');
      var rs = S.data.settings.revision_settings, once = Revisions.previousDayMode();
      // previous-day mode: a new question is revised tomorrow; a completed revision ends it (unless it needs more practice)
      var next = !(once && type === 'revision' && !opts.needsPractice);
      var intervals = once ? { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 } : rs.intervals;
      return guard(S.backend.recordPractice({ question_id: qid, confidence: +confidence, duration: Math.max(1, Math.min(120, opts.duration || 1)),
        type: type, status: status, today: D.today(), intervals: intervals, schedule_next: next })).then(S.refresh).then(Planner.syncSessions).then(function () { return Planner.syncRevisionSession(); });
    },
    markConfident: function (qid, opts) {
      if (!Progress.isDone(qid)) return Progress.record(qid, 5, { status: 'CONFIDENT', duration: opts && opts.duration });
      var pr = Progress.get(qid);
      return guard(S.backend.upsertProgress({ question_id: qid, status: 'CONFIDENT', confidence_level: Math.max(4, pr.confidence_level || 0) })).then(S.refresh).then(Planner.syncSessions);
    },
    changeConfidence: function (qid, c) {
      if (Revisions.previousDayMode()) return guard(S.backend.upsertProgress({ question_id: qid, confidence_level: +c })).then(S.refresh);
      var pr = Progress.get(qid), old = pr.confidence_level || 0, today = D.today();
      var target = D.addDays(today, +S.data.settings.revision_settings.intervals[c] || 1);
      var pending = Revisions.pendingFor(qid), chain = Promise.resolve();
      if (pending) {
        var date = c < old ? (pending.revision_date < target ? pending.revision_date : target) : target;
        chain = S.backend.update('revision_schedule', pending.id, { revision_date: date }).then(function () { target = date; });
      } else if (Progress.isDone(qid)) {
        chain = S.backend.insert('revision_schedule', [{ question_id: qid, revision_date: target, revision_status: 'pending' }]);
      }
      return guard(chain.then(function () {
        var patch = { question_id: qid, confidence_level: +c };
        if (Progress.isDone(qid)) patch.next_revision_at = target;
        return S.backend.upsertProgress(patch);
      })).then(S.refresh);
    }
  };

  /* ---------- PracticeHistoryService ---------- */
  var History = S.History = {
    all: function () { return S.data.history; },
    forQuestion: function (qid) { return S.data.history.filter(function (h) { return h.question_id === qid; }); },
    onDate: function (date) { return S.data.history.filter(function (h) { return h.practice_date === date; }); },
    minutesOn: function (date) { return History.onDate(date).reduce(function (a, h) { return a + (+h.duration_minutes || 0); }, 0); }
  };

  /* ---------- RevisionService ---------- */
  var Revisions = S.Revisions = {
    previousDayMode: function () { return (S.data.settings.revision_settings.mode || 'previous_day') === 'previous_day'; },
    cap: function () { return Revisions.previousDayMode() ? 1000 : (+S.data.settings.revision_settings.max_revisions_per_day || 10); },
    /* Previous-day tracker: for each date you covered new questions, how many have been revised since. */
    dayTracker: function (n) {
      var byDate = {}, revisedOn = {}, today = D.today();
      S.data.history.forEach(function (h) {
        if (h.practice_type === 'new') { (byDate[h.practice_date] = byDate[h.practice_date] || {})[h.question_id] = true; }
      });
      S.data.history.forEach(function (h) {
        if (h.practice_type !== 'revision') return;
        Object.keys(byDate).forEach(function (d) { if (byDate[d][h.question_id] && h.practice_date > d) { var k = d + '|' + h.question_id; if (!revisedOn[k] || h.practice_date < revisedOn[k]) revisedOn[k] = h.practice_date; } });
      });
      return Object.keys(byDate).sort().reverse().slice(0, n || 60).map(function (d) {
        var ids = Object.keys(byDate[d]), done = ids.filter(function (id) { return revisedOn[d + '|' + id]; });
        var dates = done.map(function (id) { return revisedOn[d + '|' + id]; }).sort();
        var status = done.length === ids.length ? 'complete' : d >= today ? 'tomorrow' : done.length ? 'partial' : D.addDays(d, 1) === today ? 'due' : 'overdue';
        return { date: d, ids: ids, covered: ids.length, revised: done.length, pending: ids.length - done.length, firstRevised: dates[0] || null, lastRevised: dates[dates.length - 1] || null, status: status,
          pendingIds: ids.filter(function (id) { return !revisedOn[d + '|' + id]; }) };
      });
    },
    pendingFor: function (qid) { return S.data.revisions.filter(function (r) { return r.question_id === qid && r.revision_status === 'pending'; })[0] || null; },
    categories: function (date) {
      date = date || D.today();
      var out = { overdue: [], dueToday: [], upcoming: [], completed: [], missed: [] };
      var missAfter = +(S.data.settings.revision_settings.missed_after_days || 7);
      S.data.revisions.forEach(function (r) {
        if (r.revision_status === 'completed') out.completed.push(r);
        else if (r.revision_status === 'pending') {
          if (r.revision_date < date) (D.diffDays(r.revision_date, date) >= missAfter ? out.missed : out.overdue).push(r);
          else if (r.revision_date === date) out.dueToday.push(r); else out.upcoming.push(r);
        }
      });
      var conf = function (q) { return Progress.get(q).confidence_level; };
      // Missed = still pending a week or more after its date. It stays due until you record it.
      out.missed = P.prioritizeRevisions(out.missed, conf, date);
      out.overdue = P.prioritizeRevisions(out.overdue, conf, date);
      out.dueToday = P.prioritizeRevisions(out.dueToday, conf, date);
      out.upcoming.sort(function (a, b) { return a.revision_date < b.revision_date ? -1 : 1; });
      out.completed.sort(function (a, b) { return (a.completed_at || '') > (b.completed_at || '') ? -1 : 1; });
      return out;
    },
    due: function (date) { var c = Revisions.categories(date); return c.missed.concat(c.overdue, c.dueToday); },
    schedule: function (qid, date) {
      var pending = Revisions.pendingFor(qid);
      var op = pending ? S.backend.update('revision_schedule', pending.id, { revision_date: date })
        : S.backend.insert('revision_schedule', [{ question_id: qid, revision_date: date, revision_status: 'pending' }]);
      return guard(op.then(function () { return S.backend.upsertProgress({ question_id: qid, next_revision_at: date }); })).then(S.refresh);
    },
    complete: function (qid, confidence, duration) { return Progress.record(qid, confidence, { type: 'revision', duration: duration }); },
    compliance: function (today) {
      today = today || D.today();
      var due = S.data.revisions.filter(function (r) { return r.revision_date <= today && (r.revision_status === 'pending' || r.revision_status === 'completed'); });
      var done = due.filter(function (r) { return r.revision_status === 'completed'; }).length;
      return { due: due.length, completed: done, pct: due.length ? done / due.length * 100 : null };
    }
  };

  /* ---------- StudySettingsService ---------- */
  var Settings = S.Settings = {
    get: function () { return S.data.settings; },
    save: function (s, silent) {
      var n = P.normalizeSettings(s);
      var row = { study_start_time: n.study_start_time, daily_duration_minutes: +n.daily_duration_minutes,
        javascript_daily_target: +n.javascript_daily_target, typescript_daily_target: +n.typescript_daily_target,
        angular_daily_target: +n.angular_daily_target, study_days: n.study_days.map(Number), weekly_review_day: (n.weekly_review_day === null || n.weekly_review_day === '') ? null : +n.weekly_review_day,
        revision_settings: n.revision_settings };
      var p = guard(S.backend.saveSettings(row)).then(S.refresh);
      return silent ? p : p.then(function () { return Planner.regenerateFuture(); });
    }
  };

  /* ---------- DayPlannerService ---------- */
  var Planner = S.DayPlanner = {
    goal: function (date) { return S.data.goals.filter(function (g) { return g.plan_date === date; })[0] || null; },
    sessionsOn: function (date) {
      return S.data.sessions.filter(function (s) { return s.session_date === date && s.status !== 'superseded'; })
        .sort(function (a, b) { return a.start_time < b.start_time ? -1 : a.start_time > b.start_time ? 1 : 0; });
    },
    session: function (id) { return S.data.sessions.filter(function (s) { return s.id === id; })[0]; },
    questionsOf: function (sid) { return S.data.sessionQs.filter(function (q) { return q.session_id === sid; }).sort(function (a, b) { return Questions.get(a.question_id).order - Questions.get(b.question_id).order; }); },
    allocatedOn: function (date) {
      var ids = {}, live = {};
      Planner.sessionsOn(date).forEach(function (s) { live[s.id] = true; });
      S.data.sessionQs.forEach(function (q) { if (live[q.session_id] && q.completion_status !== 'carried_forward') ids[q.question_id] = true; });
      return ids;
    },
    /* Close past sessions: pending questions are carried forward, unfinished sessions become missed. */
    closePast: function (today) {
      var ops = [];
      S.data.sessions.forEach(function (s) {
        if (s.session_date >= today) return;
        var qs = Planner.questionsOf(s.id), pending = qs.filter(function (q) { return q.completion_status === 'pending'; });
        // a question already practised (from any screen) by that day counts as done, not missed
        if (s.session_type === 'new') {
          var doneBy = pending.filter(function (q) { return Planner.practisedBy(q.question_id, s.session_date); });
          doneBy.forEach(function (q) { ops.push(function () { return S.backend.update('study_session_questions', q.id, { completion_status: 'completed', completed_at: Planner.practisedBy(q.question_id, s.session_date) }); }); });
          pending = pending.filter(function (q) { return doneBy.indexOf(q) < 0; });
        }
        pending.forEach(function (q) { ops.push(function () { return S.backend.update('study_session_questions', q.id, { completion_status: 'carried_forward' }); }); });
        if (s.status === 'upcoming' || s.status === 'in_progress') {
          var st = pending.length === 0 ? 'completed' : 'missed';
          ops.push(function () { return S.backend.update('study_sessions', s.id, { status: st }); });
        }
      });
      return ops.reduce(function (p, f) { return p.then(f); }, Promise.resolve()).then(function () { return ops.length; });
    },
    /* Timestamp of the first 'new' practice of a question on or before a date (null if none). */
    practisedBy: function (qid, date) {
      var h = S.data.history.filter(function (x) { return x.question_id === qid && x.practice_type === 'new' && x.practice_date <= date; })[0];
      return h ? h.created_at : null;
    },
    /* Repair: sessions marked missed although every question was practised by that day become completed. */
    repairMissed: function () {
      var ops = [];
      S.data.sessions.forEach(function (s) {
        if (s.status !== 'missed' || s.session_type !== 'new') return;
        var qs = Planner.questionsOf(s.id), fix = [], ok = true;
        qs.forEach(function (q) {
          if (q.completion_status === 'completed') return;
          var at = Planner.practisedBy(q.question_id, s.session_date);
          var clash = S.data.sessionQs.some(function (o) { return o.id !== q.id && o.question_id === q.question_id && o.session_date === q.session_date && o.completion_status !== 'carried_forward'; });
          if (at && !clash) fix.push([q, at]); else ok = false;
        });
        if (!ok || !qs.length) return;
        var last = fix.reduce(function (m, x) { return x[1] > m ? x[1] : m; }, '') || s.session_date + 'T23:00:00Z';
        fix.forEach(function (x) { ops.push(function () { return S.backend.update('study_session_questions', x[0].id, { completion_status: 'completed', completed_at: x[1] }); }); });
        ops.push(function () { return S.backend.update('study_sessions', s.id, { status: 'completed', completed_at: last, completed_on: s.session_date, started_at: s.started_at || last }); });
      });
      if (!ops.length) return Promise.resolve(0);
      return ops.reduce(function (p, f) { return p.then(f); }, Promise.resolve()).then(S.refresh).then(function () { return ops.length; });
    },
    /* Materialize today's plan once (sessions + allocated questions are persisted). */
    ensureToday: function () {
      var today = D.today(), st = S.data.settings;
      return guard(Planner.closePast(today).then(function (n) {
        var goal = Planner.goal(today), type = P.dayType(st, today);
        // A goal can already exist when a session was rescheduled into today; the regular plan is still built once.
        var built = goal && Planner.sessionsOn(today).some(function (s) { return !Planner.isRescheduledIn(s); });
        if (built || type === 'off') return n ? S.refresh() : null;
        return Planner.buildDay(today, type, goal).then(S.refresh);
      }).then(function () { return Planner.repairMissed(); }).then(function () { return Planner.syncRevisionSession(); }));
    },
    /* Root-cause fix for the empty Revision session: it used to be filled once, when the day was created
       (usually before any practice), and never again. It now picks up every revision that is due or
       overdue, whenever the app loads and after each practice. Capped by "max revisions per day" pending. */
    syncRevisionSession: function () {
      var today = D.today();
      var s = Planner.sessionsOn(today).filter(function (x) { return x.session_type === 'revision' && (x.status === 'upcoming' || x.status === 'in_progress'); })[0];
      if (!s) return Promise.resolve(0);
      var rows = Planner.questionsOf(s.id), pending = rows.filter(function (q) { return q.completion_status === 'pending'; }).length;
      var taken = Planner.allocatedOn(today), room = Math.max(0, Revisions.cap() - pending);
      var add = Revisions.due(today).filter(function (r) { return !taken[r.question_id]; }).slice(0, room)
        .map(function (r) { return { session_id: s.id, question_id: r.question_id, session_date: today, completion_status: 'pending', completed_at: null }; });
      if (!add.length) return Promise.resolve(0);
      return guard(S.backend.insert('study_session_questions', add)).then(S.refresh).then(function () { return add.length; });
    },
    isRescheduledIn: function (s) { return /^Rescheduled: /.test(s.session_title); },
    buildDay: function (date, type, existingGoal) {
      var st = S.data.settings, slots = P.sessionSlots(st), plan = [], target = 0;
      var taken = Planner.allocatedOn(date), res = Planner.reserved();
      Object.keys(res).forEach(function (k) { taken[k] = true; });
      // the day's random challenge questions never go into the same day's planned sessions
      if (S.Learn) S.Learn.challengeIds(date).forEach(function (k) { taken[k] = true; });
      var avail = function (id) { return !Progress.isDone(id) && !taken[id]; };
      if (type === 'study') {
        // Rescheduled-in questions use up their topic's slots so the day is not overloaded.
        var tgt = P.targets(st);
        Planner.sessionsOn(date).forEach(function (s) {
          if (s.session_type === 'new' && s.topic_id && s.status !== 'rescheduled') tgt[s.topic_id] = Math.max(0, tgt[s.topic_id] - Planner.questionsOf(s.id).length);
        });
        var alloc = P.allocate(Questions.all(), tgt, avail);
        slots.forEach(function (sl) {
          if (sl.type === 'new' && !alloc[sl.topic].length && tgt[sl.topic] === 0 && P.targets(st)[sl.topic] > 0) return; // topic fully covered by a rescheduled session
          if (sl.type === 'new') {
            plan.push({ slot: sl, title: TOPIC_META[sl.topic].name, topic: sl.topic, type: 'new', ids: alloc[sl.topic] });
            target += alloc[sl.topic].length;
          } else {
            var due = Revisions.due(date).slice(0, Revisions.cap());
            plan.push({ slot: sl, title: 'Revision', topic: null, type: 'revision', ids: due.map(function (r) { return r.question_id; }) });
          }
        });
      } else { // weekly review day — no new questions
        var start = st.study_start_time, revMin = Math.max(30, +st.revision_settings.revision_minutes || 30);
        var weekAgo = D.addDays(date, -7), pendingIds = [], seen = {};
        S.data.sessions.forEach(function (s) {
          if (s.session_date < weekAgo || s.session_date >= date || s.session_type !== 'new') return;
          Planner.questionsOf(s.id).forEach(function (q) { if (!Progress.isDone(q.question_id) && !seen[q.question_id] && !taken[q.question_id]) { seen[q.question_id] = true; pendingIds.push(q.question_id); } });
        });
        var rev = Revisions.due(date).map(function (r) { return r.question_id; });
        Analytics.weak().lowConfidence.forEach(function (p) { if (rev.indexOf(p.question_id) < 0) rev.push(p.question_id); });
        rev = rev.filter(function (id) { return !taken[id] && !seen[id]; }).slice(0, +st.revision_settings.review_day_max_revisions || 25);
        var half = Math.floor(st.daily_duration_minutes / 2);
        plan.push({ slot: { start: start, end: D.addMinutes(start, half) }, title: 'Weekly review: pending questions', topic: null, type: 'review', ids: pendingIds });
        plan.push({ slot: { start: D.addMinutes(start, half), end: D.addMinutes(start, half + revMin) }, title: 'Weekly review: revision & weak questions', topic: null, type: 'revision', ids: rev });
      }
      var carried = Planner.sessionsOn(date).filter(function (s) { return s.session_type === 'new' && s.status !== 'rescheduled'; })
        .reduce(function (a, s) { return a + Planner.questionsOf(s.id).length; }, 0);
      target += carried;
      var goalP = existingGoal
        ? S.backend.update('daily_goals', existingGoal.id, { target_questions: target, target_duration_minutes: +st.daily_duration_minutes }).then(function (g) { return [g]; })
        : S.backend.insert('daily_goals', [{ plan_date: date, target_questions: target, target_duration_minutes: +st.daily_duration_minutes }]);
      return goalP.then(function (g) {
        var goal = g[0];
        var rows = plan.map(function (p) { return { daily_goal_id: goal.id, session_title: p.title, session_date: date, start_time: p.slot.start, end_time: p.slot.end, topic_id: p.topic, session_type: p.type, status: 'upcoming', rescheduled_to: null }; });
        return S.backend.insert('study_sessions', rows).then(function (sess) {
          var qrows = [];
          sess.forEach(function (s, i) { plan[i].ids.forEach(function (qid) { qrows.push({ session_id: s.id, question_id: qid, session_date: date, completion_status: 'pending', completed_at: null }); }); });
          return qrows.length ? S.backend.insert('study_session_questions', qrows) : null;
        });
      });
    },
    /* Settings changed: today's untouched sessions are rebuilt; past days are never modified.
       Future days are projections, so they always follow the latest settings automatically. */
    regenerateFuture: function () {
      var today = D.today(), g = Planner.goal(today);
      if (!g) return Planner.ensureToday();
      var sess = Planner.sessionsOn(today);
      var touched = sess.some(function (s) { return s.status !== 'upcoming' || Planner.questionsOf(s.id).some(function (q) { return q.completion_status !== 'pending'; }); });
      if (touched) return Promise.resolve(false);
      var ops = sess.map(function (s) { return function () {
        return Promise.all(Planner.questionsOf(s.id).map(function (q) { return S.backend.update('study_session_questions', q.id, { completion_status: 'carried_forward' }); }))
          .then(function () { return S.backend.update('study_sessions', s.id, { status: 'superseded' }); });
      }; });
      return guard(ops.reduce(function (p, f) { return p.then(f); }, Promise.resolve())
        .then(S.refresh).then(function () { var t = P.dayType(S.data.settings, today); return t === 'off' ? S.backend.update('daily_goals', g.id, { target_questions: 0 }) : Planner.buildDay(today, t, g); }).then(S.refresh)).then(function () { return true; });
    },
    sessionStats: function (s) {
      var qs = Planner.questionsOf(s.id), done = qs.filter(function (q) { return q.completion_status === 'completed' || (s.session_type !== 'revision' && Progress.isDone(q.question_id) && q.completion_status !== 'carried_forward'); }).length;
      if (s.session_type === 'revision') {
        done = qs.filter(function (q) { return q.completion_status === 'completed'; }).length;
      }
      var status = s.status;
      if (status === 'upcoming' || status === 'in_progress') {
        if (qs.length && done === qs.length) status = 'completed';
        else if (done > 0 && status === 'upcoming') status = 'in_progress';
        if (s.session_date < D.today()) status = 'missed';
      }
      return { total: qs.length, done: done, pending: qs.length - done, pct: qs.length ? done / qs.length * 100 : 0, status: status };
    },
    start: function (s) {
      if (s.status !== 'upcoming' && s.started_at) return Promise.resolve();
      var patch = { started_at: s.started_at || new Date().toISOString() }; if (s.status === 'upcoming') patch.status = 'in_progress';
      return guard(S.backend.update('study_sessions', s.id, patch)).then(S.refresh);
    },
    /* Completing never ticks questions. Unfinished ones are released at once so the next session picks them up. */
    complete: function (s) {
      var pending = Planner.questionsOf(s.id).filter(function (q) { return q.completion_status === 'pending' && !(s.session_type !== 'revision' && Progress.isDone(q.question_id)); });
      return guard(Promise.all(pending.map(function (q) { return S.backend.update('study_session_questions', q.id, { completion_status: 'carried_forward' }); }))
        .then(function () { return S.backend.update('study_sessions', s.id, Planner.donePatch(s)); })).then(S.refresh);
    },
    donePatch: function (s) { var now = new Date().toISOString(); return { status: 'completed', completed_at: now, completed_on: D.today(), started_at: s.started_at || now }; },
    /* After practice: any open session whose questions are all done is marked completed with its actual date. */
    syncSessions: function () {
      var ops = [];
      S.data.sessions.forEach(function (s) {
        if (s.status !== 'upcoming' && s.status !== 'in_progress') return;
        var st = Planner.sessionStats(s);
        if (st.total > 0 && st.done === st.total) ops.push(function () { return S.backend.update('study_sessions', s.id, Planner.donePatch(s)); });
        else if (st.done > 0 && s.status === 'upcoming') ops.push(function () { return S.backend.update('study_sessions', s.id, { status: 'in_progress', started_at: s.started_at || new Date().toISOString() }); });
      });
      if (!ops.length) return Promise.resolve();
      return ops.reduce(function (p, fn) { return p.then(fn); }, Promise.resolve()).then(S.refresh);
    },
    /* Questions held by open sessions from today onwards (including days started early). */
    reserved: function () {
      var today = D.today(), out = {};
      S.data.sessions.forEach(function (s) {
        if (s.session_date < today || s.status === 'rescheduled' || s.status === 'superseded' || s.status === 'missed') return;
        Planner.questionsOf(s.id).forEach(function (q) { if (q.completion_status !== 'carried_forward') out[q.question_id] = true; });
      });
      return out;
    },
    built: function (date) { return !!Planner.goal(date) && Planner.sessionsOn(date).some(function (s) { return !Planner.isRescheduledIn(s); }); },
    /* Create a future day's sessions now so they can be studied early. The scheduled date is unchanged. */
    materialize: function (date) {
      if (Planner.built(date)) return Promise.resolve(false);
      var t = P.dayType(S.data.settings, date); if (t === 'off') return Promise.resolve(false);
      return guard(Planner.buildDay(date, t, Planner.goal(date))).then(S.refresh).then(function () { return true; });
    },
    timing: function (s) {
      if (s.status !== 'completed' || !s.completed_on) return null;
      return s.completed_on < s.session_date ? 'early' : s.completed_on > s.session_date ? 'late' : 'on_time';
    },
    /* The next unfinished session on any date. Creates the next study day when everything open is done. */
    nextAvailable: function () {
      var today = D.today();
      function open() {
        return S.data.sessions.filter(function (s) {
          if (s.session_date < today || (s.status !== 'upcoming' && s.status !== 'in_progress')) return false;
          var st = Planner.sessionStats(s); return st.total > 0 && st.pending > 0 && s.session_type !== 'revision';
        }).sort(function (a, b) { return a.session_date < b.session_date ? -1 : a.session_date > b.session_date ? 1 : (a.start_time < b.start_time ? -1 : 1); })[0] || null;
      }
      var found = open(); if (found) return Promise.resolve(found);
      if (Analytics.counts().remaining === 0) return Promise.resolve(null);
      var d = D.addDays(today, 1), tries = 0;
      function step() {
        if (tries++ > 60) return Promise.resolve(null);
        if (P.dayType(S.data.settings, d) !== 'study' || Planner.built(d)) { d = D.addDays(d, 1); return step(); }
        return Planner.materialize(d).then(function () { var x = open(); if (x) return x; d = D.addDays(d, 1); return step(); });
      }
      return step();
    },
    /* Move a session's pending questions to another date (kept in history as 'rescheduled'). */
    reschedule: function (s, date) {
      var pending = Planner.questionsOf(s.id).filter(function (q) { return q.completion_status === 'pending'; });
      var taken = Planner.allocatedOn(date);
      var ids = pending.map(function (q) { return q.question_id; }).filter(function (id) { return !taken[id]; });
      var goal = Planner.goal(date);
      var goalP = goal ? Promise.resolve(goal) : S.backend.insert('daily_goals', [{ plan_date: date, target_questions: 0, target_duration_minutes: S.data.settings.daily_duration_minutes }]).then(function (g) { return g[0]; });
      return guard(Promise.all(pending.map(function (q) { return S.backend.update('study_session_questions', q.id, { completion_status: 'carried_forward' }); }))
        .then(function () { return S.backend.update('study_sessions', s.id, { status: 'rescheduled', rescheduled_to: date }); })
        .then(function () { return goalP; })
        .then(function (g) {
          return S.backend.insert('study_sessions', [{ daily_goal_id: g.id, session_title: s.session_title.replace(/^(Rescheduled: )?/, 'Rescheduled: '), session_date: date,
            start_time: s.start_time, end_time: s.end_time, topic_id: s.topic_id, session_type: s.session_type, status: 'upcoming', rescheduled_to: null }]).then(function (ns) {
            var add = s.session_type === 'new' ? ids.length : 0;
            var rows = ids.map(function (id) { return { session_id: ns[0].id, question_id: id, session_date: date, completion_status: 'pending', completed_at: null }; });
            return (rows.length ? S.backend.insert('study_session_questions', rows) : Promise.resolve())
              .then(function () { return add ? S.backend.update('daily_goals', g.id, { target_questions: (+g.target_questions || 0) + add }) : null; });
          });
        })).then(S.refresh);
    },
    /* Day summary. Today/past use persisted sessions; future days use the projection. */
    day: function (date) {
      var today = D.today(), st = S.data.settings, goal = Planner.goal(date), sess = Planner.sessionsOn(date);
      var out = { date: date, type: P.dayType(st, date), persisted: !!goal || sess.length > 0, sessions: [], target: 0, done: 0, plannedMinutes: 0, actualMinutes: History.minutesOn(date) };
      // actual completions on this date, wherever they were scheduled
      var newIds = {}; History.onDate(date).forEach(function (h) { if (h.practice_type === 'new') newIds[h.question_id] = true; });
      out.done = Object.keys(newIds).length; out.scheduledDone = 0;
      if (out.persisted) {
        out.target = goal ? +goal.target_questions : 0; out.plannedMinutes = goal ? +goal.target_duration_minutes : 0;
        sess.forEach(function (s) {
          var stt = Planner.sessionStats(s); out.sessions.push({ s: s, stats: stt });
          if (s.session_type === 'new' && s.status !== 'rescheduled') out.scheduledDone += stt.done;
        });
        if (out.target === 0) out.target = sess.filter(function (s) { return s.session_type === 'new' && s.status !== 'rescheduled'; }).reduce(function (a, s) { return a + Planner.questionsOf(s.id).length; }, 0);
      } else if (date > today) {
        var proj = Planner.projection(date).days.filter(function (d) { return d.date === date; })[0];
        if (proj && proj.alloc) {
          var slots = P.sessionSlots(st);
          slots.forEach(function (sl) {
            var ids = sl.type === 'new' ? proj.alloc[sl.topic] : [];
            out.sessions.push({ projected: true, s: { id: null, session_title: sl.type === 'new' ? TOPIC_META[sl.topic].name : 'Revision', topic_id: sl.topic, session_type: sl.type, start_time: sl.start, end_time: sl.end, session_date: date, status: 'upcoming' }, ids: ids,
              stats: { total: ids.length, done: 0, pending: ids.length, pct: 0, status: 'upcoming' } });
          });
          out.target = proj.count; out.plannedMinutes = st.daily_duration_minutes;
        }
      }
      out.pct = out.target ? out.done / out.target * 100 : null;
      out.revisionsDue = Revisions.due(date).length;
      return out;
    },
    /* Projection from tomorrow; today's persisted allocation is treated as reserved. */
    projection: function (untilDate) {
      var today = D.today(), reserved = {};
      reserved = Planner.reserved();
      // project after the last day already created (days started early are real, not projected)
      var from = D.addDays(today, 1); while (Planner.built(from)) from = D.addDays(from, 1);
      return P.project(Questions.all(), S.data.settings, Progress.isDone, from, { reserved: reserved, untilDate: untilDate });
    },
    finishDate: function () { return Planner.projection().finishDate; },
    missedHistory: function () {
      return S.data.sessions.filter(function (s) { return s.status === 'missed' || s.status === 'rescheduled'; })
        .sort(function (a, b) { return a.session_date < b.session_date ? 1 : -1; });
    }
  };

  /* ---------- DashboardAnalyticsService (all computed from stored records) ---------- */
  var Analytics = S.Analytics = {
    counts: function (topic) {
      var qs = topic ? Questions.byTopic(topic) : Questions.all(), c = { total: qs.length, NOT_STARTED: 0, LEARNING: 0, PRACTISED: 0, CONFIDENT: 0, conf: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } };
      qs.forEach(function (q) { var p = Progress.get(q.id); c[p.status]++; if (p.confidence_level) c.conf[p.confidence_level]++; });
      c.practised = c.PRACTISED + c.CONFIDENT; c.confident = c.CONFIDENT; c.remaining = c.NOT_STARTED + c.LEARNING;
      c.coverage = c.total ? c.practised / c.total * 100 : 0; c.mastery = c.total ? c.confident / c.total * 100 : 0;
      return c;
    },
    list: function (kind) {
      var all = Questions.all();
      if (kind === 'practised') return all.filter(function (q) { return Progress.isDone(q.id); });
      if (kind === 'confident') return all.filter(function (q) { return Progress.status(q.id) === 'CONFIDENT'; });
      if (kind === 'remaining') return all.filter(function (q) { var s = Progress.status(q.id); return s === 'NOT_STARTED' || s === 'LEARNING'; });
      if (TOPIC_META[kind]) return Questions.byTopic(kind);
      return all;
    },
    week: function (anyDate) {
      var start = D.weekStart(anyDate || D.today()), today = D.today(), days = [], planned = 0, completed = 0, hit = 0, sched = 0, attempts = 0, revs = 0, missed = 0;
      for (var i = 0; i < 7; i++) {
        var d = D.addDays(start, i), info = Planner.day(d), h = History.onDate(d);
        days.push({ date: d, info: info, attempts: h.length });
        attempts += h.length; revs += h.filter(function (x) { return x.practice_type === 'revision'; }).length;
        if (info.type === 'study' && d <= today) {
          planned += info.target; completed += info.done; sched++;
          if (info.target > 0 && info.done >= info.target) hit++;
        } else if (info.type === 'study') planned += info.target;
        info.sessions.forEach(function (x) { if (x.stats.status === 'missed' || x.s.status === 'rescheduled') missed++; });
      }
      return { start: start, days: days, planned: planned, completed: completed, consistency: sched ? hit / sched * 100 : null, scheduledDays: sched, hitDays: hit, attempts: attempts, revisions: revs, missed: missed };
    },
    activity: function (n) {
      var out = [], today = D.today();
      for (var i = n - 1; i >= 0; i--) {
        var d = D.addDays(today, -i), row = { date: d, js: 0, ts: 0, ng: 0, total: 0 };
        History.onDate(d).forEach(function (h) { var q = Questions.get(h.question_id); if (q) { row[q.topic]++; row.total++; } });
        out.push(row);
      }
      return out;
    },
    weak: function () {
      var today = D.today(), byQ = {};
      var low = [], frequent = [], overdue = [], repeated = [];
      Questions.all().forEach(function (q) {
        var p = Progress.get(q.id);
        if (p.attempt_count > 0 && p.confidence_level && p.confidence_level <= 2) low.push(p);
        if (p.attempt_count >= 3 && p.confidence_level && p.confidence_level <= 3) frequent.push(p);
        if (p.total_revision_count >= 3 && p.confidence_level && p.confidence_level <= 3) repeated.push(p);
        byQ[q.id] = p;
      });
      var rc = Revisions.categories(today);
      rc.missed.concat(rc.overdue).forEach(function (r) { overdue.push(byQ[r.question_id] || Progress.get(r.question_id)); });
      var all = {}; [low, frequent, overdue, repeated].forEach(function (a) { a.forEach(function (p) { all[p.question_id] = true; }); });
      return { lowConfidence: low, frequentLow: frequent, overdue: overdue, repeated: repeated, uniqueCount: Object.keys(all).length };
    },
    /* Pace: unique new questions per day over the last 7 finished days (today counts only once it beats that). */
    pace: function () {
      var today = D.today(), c = Analytics.counts(), first = null, byDate = {};
      S.data.history.forEach(function (h) { if (h.practice_type === 'new') { byDate[h.practice_date] = (byDate[h.practice_date] || 0) + 1; if (!first || h.practice_date < first) first = h.practice_date; } });
      var out = { remaining: c.remaining, covered: c.practised, total: c.total, today: byDate[today] || 0, planFinish: Planner.finishDate(), avg: 0, days: 0 };
      if (first) {
        var start = D.addDays(today, -7); if (first > start) start = first;
        var past = 0, n = 0; for (var d = start; d < today; d = D.addDays(d, 1)) { past += byDate[d] || 0; n++; }
        var avgPast = n ? past / n : 0, avgWithToday = (past + out.today) / (n + 1);
        out.avg = Math.max(avgPast, avgWithToday); out.days = n + (avgWithToday > avgPast ? 1 : 0);
      }
      if (out.remaining === 0) { out.done = true; return out; }
      if (out.avg > 0) out.paceFinish = D.addDays(today, Math.ceil(out.remaining / out.avg));
      if (out.planFinish) {
        var left = Math.max(1, D.diffDays(today, out.planFinish) + 1);
        out.neededPerDay = Math.ceil(out.remaining / left);
        if (out.paceFinish) out.diff = D.diffDays(out.paceFinish, out.planFinish);   // + = ahead of plan, - = behind
      }
      return out;
    },
    recent: function (n) { return S.data.history.slice(-n).reverse(); },
    sessionReport: function () {
      var r = { scheduled: 0, completed: 0, early: 0, on_time: 0, late: 0, pending: 0, missed: 0, rescheduled: 0 };
      S.data.sessions.forEach(function (s) {
        if (s.status === 'superseded' || Planner.sessionStats(s).total === 0) return;
        r.scheduled++;
        if (s.status === 'completed') { r.completed++; var t = Planner.timing(s); if (t) r[t]++; }
        else if (s.status === 'missed') r.missed++;
        else if (s.status === 'rescheduled') r.rescheduled++;
        else r.pending++;
      });
      return r;
    }
  };

  S.TOPIC_META = TOPIC_META;
})(this);
