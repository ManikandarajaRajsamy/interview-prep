/* StudyPlanGeneratorService — pure planning logic (no DOM, no storage).
   Works in the browser (window.Planner) and in Node (module.exports) for tests. */
(function (root) {
  'use strict';
  var TOPICS = ['js', 'ts', 'ng'];

  // ---------- dates (local calendar days as 'YYYY-MM-DD') ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return toStr(d); }
  function dow(s) { return parse(s).getDay(); } // 0 = Sunday
  function today() { return toStr(new Date()); }
  function diffDays(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }
  function weekStart(s) { var d = dow(s); return addDays(s, -((d + 6) % 7)); } // Monday

  var DEFAULT_SETTINGS = {
    study_start_time: '07:00',
    daily_duration_minutes: 120,
    javascript_daily_target: 5,
    typescript_daily_target: 3,
    angular_daily_target: 6,
    study_days: [0, 1, 2, 3, 4, 5, 6],   // study every day
    weekly_review_day: null,             // no weekly review day (can be turned on in Settings)
    revision_settings: {
      intervals: { 1: 1, 2: 2, 3: 3, 4: 7, 5: 15 },
      revision_minutes: 30,
      max_revisions_per_day: 10,
      review_day_max_revisions: 25,
      mode: 'previous_day',   // 'previous_day': everything covered today is revised once tomorrow; 'spaced': confidence intervals
      plan_version: 3
    }
  };

  function normalizeSettings(s) {
    var out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    if (!s) return out;
    Object.keys(out).forEach(function (k) {
      if (k === 'weekly_review_day') { if (s[k] !== undefined) out[k] = s[k] === '' ? null : s[k]; }   // null = no weekly review
      else if (s[k] !== undefined && s[k] !== null && k !== 'revision_settings') out[k] = s[k];
    });
    var rs = s.revision_settings || {};
    Object.keys(out.revision_settings).forEach(function (k) {
      if (rs[k] !== undefined && rs[k] !== null) out.revision_settings[k] = rs[k];
    });
    if (typeof out.study_days === 'string') out.study_days = out.study_days.split(',').map(Number);
    out.study_start_time = String(out.study_start_time).slice(0, 5);
    return out;
  }

  function targets(settings) {
    return { js: +settings.javascript_daily_target || 0, ts: +settings.typescript_daily_target || 0, ng: +settings.angular_daily_target || 0 };
  }
  function dailyTarget(settings) { var t = targets(settings); return t.js + t.ts + t.ng; }
  function isReviewDay(settings, date) { return settings.weekly_review_day !== null && settings.weekly_review_day !== '' && dow(date) === +settings.weekly_review_day; }
  function isStudyDay(settings, date) { return !isReviewDay(settings, date) && settings.study_days.indexOf(dow(date)) > -1; }
  function dayType(settings, date) { return isReviewDay(settings, date) ? 'review' : (isStudyDay(settings, date) ? 'study' : 'off'); }

  /* Allocate new questions for one day.
     questions: ordered [{id, topic}]   available(id) -> bool (not practised and not already allocated that day)
     A topic's slots are only redistributed when that topic has nothing left to allocate. */
  function allocate(questions, tgt, available) {
    var pools = {}, take = {}, spare = 0;
    TOPICS.forEach(function (t) {
      pools[t] = questions.filter(function (q) { return q.topic === t && available(q.id); }).map(function (q) { return q.id; });
    });
    TOPICS.forEach(function (t) {
      var want = tgt[t] || 0;
      if (pools[t].length === 0) { spare += want; take[t] = 0; }
      else take[t] = Math.min(want, pools[t].length);
    });
    var gave = true;
    while (spare > 0 && gave) {
      gave = false;
      TOPICS.forEach(function (t) {
        if (spare > 0 && (tgt[t] || 0) > 0 && pools[t].length > take[t]) { take[t]++; spare--; gave = true; }
      });
    }
    var out = {};
    TOPICS.forEach(function (t) { out[t] = pools[t].slice(0, take[t]); });
    return out;
  }

  function addMinutes(hhmm, mins) {
    var p = hhmm.split(':'), t = (+p[0]) * 60 + (+p[1]) + mins;
    t = ((t % 1440) + 1440) % 1440;
    return pad(Math.floor(t / 60)) + ':' + pad(t % 60);
  }

  /* Time slots for a study day: one per topic with a target, then revision. */
  function sessionSlots(settings) {
    var tgt = targets(settings), revMin = +settings.revision_settings.revision_minutes || 0;
    var topics = TOPICS.filter(function (t) { return tgt[t] > 0; });
    var per = topics.length ? Math.max(5, Math.floor((settings.daily_duration_minutes - revMin) / topics.length)) : 0;
    var cur = settings.study_start_time, slots = [];
    topics.forEach(function (t) { slots.push({ topic: t, type: 'new', start: cur, end: addMinutes(cur, per), minutes: per }); cur = addMinutes(cur, per); });
    if (revMin > 0) slots.push({ topic: null, type: 'revision', start: cur, end: addMinutes(cur, revMin), minutes: revMin });
    return slots;
  }

  /* Order due revisions: overdue first (oldest first), then lowest confidence. */
  function prioritizeRevisions(revs, confidenceOf, date) {
    return revs.slice().sort(function (a, b) {
      var ao = a.revision_date < date ? 0 : 1, bo = b.revision_date < date ? 0 : 1;
      if (ao !== bo) return ao - bo;
      var ca = confidenceOf(a.question_id) || 0, cb = confidenceOf(b.question_id) || 0;
      if (ca !== cb) return ca - cb;
      return a.revision_date < b.revision_date ? -1 : a.revision_date > b.revision_date ? 1 : 0;
    });
  }

  /* Project future study days (not persisted). Each projected day takes the next
     available questions, so the projection always reflects real progress. */
  function project(questions, settings, isDone, fromDate, opts) {
    opts = opts || {};
    var maxDays = opts.maxDays || 400, untilDate = opts.untilDate || null;
    var reserved = opts.reserved || {}; // id -> true (already allocated in persisted sessions)
    var tgt = targets(settings), used = {}, days = [], d = fromDate, remaining;
    Object.keys(reserved).forEach(function (k) { used[k] = true; });
    function avail(id) { return !isDone(id) && !used[id]; }
    if (dailyTarget(settings) === 0 || settings.study_days.length === 0) return { days: [], finishDate: null };
    var finish = null;
    for (var i = 0; i < maxDays; i++) {
      var type = dayType(settings, d), alloc = null, count = 0;
      if (type === 'study') {
        alloc = allocate(questions, tgt, avail);
        TOPICS.forEach(function (t) { alloc[t].forEach(function (id) { used[id] = true; }); count += alloc[t].length; });
        if (count > 0) finish = d;
      }
      days.push({ date: d, type: type, alloc: alloc, count: count });
      remaining = questions.filter(function (q) { return avail(q.id); }).length;
      if (untilDate) { if (d >= untilDate) break; }
      else if (remaining === 0) break;
      d = addDays(d, 1);
    }
    if (!untilDate && remaining > 0) finish = null;
    return { days: days, finishDate: finish };
  }

  var api = {
    TOPICS: TOPICS, DEFAULT_SETTINGS: DEFAULT_SETTINGS, normalizeSettings: normalizeSettings,
    targets: targets, dailyTarget: dailyTarget, isStudyDay: isStudyDay, isReviewDay: isReviewDay, dayType: dayType,
    allocate: allocate, sessionSlots: sessionSlots, prioritizeRevisions: prioritizeRevisions, project: project,
    date: { toStr: toStr, parse: parse, addDays: addDays, dow: dow, today: today, diffDays: diffDays, weekStart: weekStart, addMinutes: addMinutes }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Planner = api;
})(this);
