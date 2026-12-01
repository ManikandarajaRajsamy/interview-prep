/* Data backends. Both expose the same async interface:
     loadAll() -> { progress, practice_history, revision_schedule, daily_goals, study_sessions, study_session_questions, settings }
     insert(table, rows) -> rows      update(table, id, patch) -> row
     upsertProgress(row) -> row       saveSettings(settings) -> settings
     recordPractice(params) -> void   (atomic: progress + history + revision + session questions)
   SupabaseBackend runs record_practice as one Postgres function (a single transaction). */
(function (root) {
  'use strict';
  var D = root.Planner.date;
  var TABLES = ['progress', 'practice_history', 'revision_schedule', 'daily_goals', 'study_sessions', 'study_session_questions'];
  /* Added by migration 002. Loaded when present; the app keeps working (without gamification) if not yet migrated. */
  var LEARN_TABLES = ['learning_activity', 'xp_transactions', 'random_challenges', 'random_challenge_questions', 'user_achievements', 'user_gamification'];
  var ALL_TABLES = TABLES.concat(LEARN_TABLES);
  var UPSERT_KEY = { user_gamification: 'user_id' };
  function uid() { return (root.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2); }
  function nowIso() { return new Date().toISOString(); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  function blankProgress(qid) {
    return { question_id: qid, status: 'NOT_STARTED', confidence_level: null, attempt_count: 0, first_practised_at: null,
      last_practised_at: null, next_revision_at: null, total_revision_count: 0 };
  }

  /* Reference implementation of record_practice (mirrors supabase/migrations/001_schema.sql). */
  function applyPractice(db, p) {
    var now = nowIso();
    var pr = db.progress.filter(function (r) { return r.question_id === p.question_id; })[0];
    if (!pr) { pr = blankProgress(p.question_id); pr.id = uid(); pr.created_at = now; db.progress.push(pr); }
    var attempt = (pr.attempt_count || 0) + 1, hid = p.history_id || uid();
    db.practice_history.push({ id: hid, question_id: p.question_id, practice_date: p.today, attempt_number: attempt,
      confidence_rating: p.confidence, duration_minutes: p.duration || 0, practice_type: p.type, created_at: now });
    var next = D.addDays(p.today, +p.intervals[p.confidence] || 1);
    var pending = db.revision_schedule.filter(function (r) { return r.question_id === p.question_id && r.revision_status === 'pending'; });
    // A challenge attempt never completes or moves a scheduled revision; it only schedules one if none exists.
    if (p.type === 'challenge' && pending.length) next = pending[0].revision_date;
    else if (p.schedule_next === false) {   // revision completed and nothing more to schedule (previous-day mode)
      pending.forEach(function (r) {
        if (p.type === 'revision') { r.revision_status = 'completed'; r.completed_at = now; r.actual_completion_date = p.today; r.confidence_level = p.confidence; r.next_revision_date = null; }
        else r.revision_status = 'cancelled';
        r.updated_at = now;
      });
      next = null;
    }
    else {
      pending.forEach(function (r) {
        if (p.type === 'revision') { r.revision_status = 'completed'; r.completed_at = now; r.actual_completion_date = p.today; r.confidence_level = p.confidence; r.next_revision_date = next; }
        else r.revision_status = 'cancelled';
        r.updated_at = now;
      });
      db.revision_schedule.push({ id: p.revision_id || uid(), question_id: p.question_id, revision_date: next, revision_status: 'pending', completed_at: null,
        source_practice_history_id: hid, confidence_level: p.confidence, preparation_cycle_id: 'main', created_at: now, updated_at: now });
    }
    if (p.type === 'revision') pr.total_revision_count = (pr.total_revision_count || 0) + 1;
    pr.status = p.status; pr.confidence_level = p.confidence; pr.attempt_count = attempt;
    pr.first_practised_at = pr.first_practised_at || now; pr.last_practised_at = now; pr.next_revision_at = next; pr.updated_at = now;
    var live = {};
    db.study_sessions.forEach(function (s) { if (s.status !== 'missed' && s.status !== 'rescheduled' && s.status !== 'superseded') live[s.id] = true; });
    db.study_session_questions.forEach(function (q) {
      if (q.question_id === p.question_id && q.completion_status === 'pending' && live[q.session_id]) { q.completion_status = 'completed'; q.completed_at = now; }
    });
  }

  // ---------------- Local (browser) backend ----------------
  function LocalBackend() {
    this.mode = 'local'; this.learnReady = true;
    this.key = 'prep-db-v1';
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(this.key) || 'null'); } catch (e) { raw = null; }
    this.db = raw || { settings: null };
    var db = this.db;
    ALL_TABLES.forEach(function (t) { if (!db[t]) db[t] = []; });
    if (!raw) this._migrateLegacy();
  }
  LocalBackend.prototype._save = function () { try { localStorage.setItem(this.key, JSON.stringify(this.db)); } catch (e) { /* storage blocked */ } };
  /* One-time import of the earlier tick-box progress (prep-v3). */
  LocalBackend.prototype._migrateLegacy = function () {
    var old = {}; try { old = JSON.parse(localStorage.getItem('prep-v3') || '{}'); } catch (e) { old = {}; }
    var db = this.db, now = nowIso(), today = D.today();
    Object.keys(old).forEach(function (qid) {
      var s = old[qid] || {}; if (!s.p && !s.c) return;
      var conf = s.c ? 5 : 3, next = D.addDays(today, s.c ? 15 : 3);
      db.progress.push({ id: uid(), question_id: qid, status: s.c ? 'CONFIDENT' : 'PRACTISED', confidence_level: conf, attempt_count: 1,
        first_practised_at: now, last_practised_at: now, next_revision_at: next, total_revision_count: 0, created_at: now, updated_at: now });
      db.revision_schedule.push({ id: uid(), question_id: qid, revision_date: next, revision_status: 'pending', completed_at: null, created_at: now, updated_at: now });
    });
    this._save();
  };
  LocalBackend.prototype.loadAll = function () { return Promise.resolve(clone(this.db)); };
  LocalBackend.prototype.insert = function (table, rows) {
    var now = nowIso(), db = this.db;
    rows = rows.map(function (r) { r = clone(r); r.id = r.id || uid(); r.created_at = now; r.updated_at = now; db[table].push(r); return r; });
    this._save(); return Promise.resolve(clone(rows));
  };
  LocalBackend.prototype.update = function (table, id, patch) {
    var row = this.db[table].filter(function (r) { return r.id === id; })[0];
    if (!row) return Promise.reject(new Error('Record not found'));
    Object.keys(patch).forEach(function (k) { row[k] = patch[k]; }); row.updated_at = nowIso();
    this._save(); return Promise.resolve(clone(row));
  };
  LocalBackend.prototype.upsertProgress = function (row) {
    var cur = this.db.progress.filter(function (r) { return r.question_id === row.question_id; })[0], now = nowIso();
    if (!cur) { cur = blankProgress(row.question_id); cur.id = uid(); cur.created_at = now; this.db.progress.push(cur); }
    Object.keys(row).forEach(function (k) { cur[k] = row[k]; }); cur.updated_at = now;
    this._save(); return Promise.resolve(clone(cur));
  };
  LocalBackend.prototype.upsert = function (table, row) {
    var key = UPSERT_KEY[table] || 'id', db = this.db, now = nowIso();
    var cur = db[table].filter(function (r) { return key === 'user_id' ? true : r[key] === row[key]; })[0];
    if (!cur) { cur = { id: uid(), created_at: now }; db[table].push(cur); }
    Object.keys(row).forEach(function (k) { cur[k] = row[k]; }); cur.updated_at = now;
    this._save(); return Promise.resolve(clone(cur));
  };
  LocalBackend.prototype.saveSettings = function (s) { this.db.settings = clone(s); this._save(); return Promise.resolve(clone(s)); };
  LocalBackend.prototype.recordPractice = function (p) { applyPractice(this.db, p); this._save(); return Promise.resolve(); };
  LocalBackend.prototype.exportLegacyProgress = function () { return clone(this.db); };

  // ---------------- Supabase backend ----------------
  var TABLE_NAME = { progress: 'question_progress' };
  function tname(t) { return TABLE_NAME[t] || t; }

  function SupabaseBackend(client, userId) { this.mode = 'supabase'; this.client = client; this.userId = userId; }
  function unwrap(res) { if (res.error) throw new Error(res.error.message || 'Database error'); return res.data; }
  SupabaseBackend.prototype.loadAll = function () {
    var c = this.client, self = this;
    var reqs = TABLES.map(function (t) {
      var q = c.from(tname(t)).select('*');
      if (t === 'practice_history') q = q.order('created_at', { ascending: true });
      return q.limit(20000).then(unwrap);
    });
    reqs.push(c.from('user_study_settings').select('*').eq('user_id', self.userId).maybeSingle().then(unwrap));
    // migration-002 tables: a missing table means "not migrated yet", not a failure
    var learn = LEARN_TABLES.map(function (t) { return c.from(t).select('*').limit(20000).then(function (res) { return res.error ? null : res.data; }); });
    return Promise.all(reqs.concat(learn)).then(function (r) {
      var out = {}; TABLES.forEach(function (t, i) { out[t] = r[i] || []; }); out.settings = r[TABLES.length];
      var ok = true; LEARN_TABLES.forEach(function (t, i) { var v = r[TABLES.length + 1 + i]; if (v === null) ok = false; out[t] = v || []; });
      self.learnReady = ok; out.learn_ready = ok; return out;
    });
  };
  SupabaseBackend.prototype.insert = function (table, rows) {
    var uidv = this.userId;
    rows = rows.map(function (r) { r = clone(r); r.user_id = uidv; return r; });
    return this.client.from(tname(table)).insert(rows).select().then(unwrap);
  };
  SupabaseBackend.prototype.update = function (table, id, patch) {
    return this.client.from(tname(table)).update(patch).eq('id', id).select().single().then(unwrap);
  };
  SupabaseBackend.prototype.upsertProgress = function (row) {
    row = clone(row); row.user_id = this.userId; delete row.id; delete row.created_at; delete row.updated_at;
    return this.client.from('question_progress').upsert(row, { onConflict: 'user_id,question_id' }).select().single().then(unwrap);
  };
  SupabaseBackend.prototype.upsert = function (table, row) {
    row = clone(row); row.user_id = this.userId; delete row.created_at; delete row.updated_at; if (UPSERT_KEY[table]) delete row.id;
    return this.client.from(table).upsert(row, { onConflict: UPSERT_KEY[table] || 'id' }).select().single().then(unwrap);
  };
  SupabaseBackend.prototype.saveSettings = function (s) {
    var row = clone(s); row.user_id = this.userId; delete row.id; delete row.created_at; delete row.updated_at;
    return this.client.from('user_study_settings').upsert(row, { onConflict: 'user_id' }).select().single().then(unwrap);
  };
  SupabaseBackend.prototype.recordPractice = function (p) {
    var self = this;
    return this.client.rpc('record_practice', {
      p_question_id: p.question_id, p_confidence: p.confidence, p_duration: p.duration || 0,
      p_type: p.type, p_status: p.status, p_today: p.today, p_intervals: p.intervals,
      p_history_id: p.history_id || null, p_revision_id: p.revision_id || null, p_schedule_next: p.schedule_next !== false
    }).then(function (res) {
      // Deploy safety: if migration 003 is not applied yet, call the previous function (same data, same transaction)
      // and, when no further revision was wanted, cancel the one it scheduled.
      if (!res.error || !/p_schedule_next|could not find the function|PGRST202/i.test((res.error.message || '') + ' ' + (res.error.code || ''))) return unwrap(res);
      return self.client.rpc('record_practice', {
        p_question_id: p.question_id, p_confidence: p.confidence, p_duration: p.duration || 0,
        p_type: p.type, p_status: p.status, p_today: p.today, p_intervals: p.intervals,
        p_history_id: p.history_id || null, p_revision_id: p.revision_id || null
      }).then(unwrap).then(function () {
        if (p.schedule_next !== false || !p.revision_id) return null;
        return self.client.from('revision_schedule').update({ revision_status: 'cancelled' }).eq('id', p.revision_id).then(unwrap);
      });
    });
  };

  // ---------------- Optimistic wrapper (instant UI, background sync) ----------------
  /* Applies every change to an in-memory copy at once, so the screen updates without waiting,
     then sends the same change to Supabase in order. The copy is cached in the browser so the
     next visit opens instantly. On a failed save, onSyncError is called (the app reloads real data). */
  function OptimisticBackend(remote, cacheKey) {
    this.mode = remote.mode; this.remote = remote; this.cacheKey = cacheKey;
    this.queue = Promise.resolve(); this.pending = 0; this.onSyncError = null; this.onSyncState = null;
    var cached = null; try { cached = JSON.parse(localStorage.getItem(cacheKey) || 'null'); } catch (e) { cached = null; }
    this.raw = cached; this.fromCache = !!cached;
  }
  OptimisticBackend.prototype._persist = function () { try { localStorage.setItem(this.cacheKey, JSON.stringify(this.raw)); } catch (e) { /* full or blocked */ } };
  OptimisticBackend.prototype._send = function (fn) {
    var self = this; self.pending++; if (self.onSyncState) self.onSyncState(self.pending);
    self.queue = self.queue.then(fn).catch(function (e) { if (self.onSyncError) self.onSyncError(e); })
      .then(function () { self.pending--; if (self.onSyncState) self.onSyncState(self.pending); });
    return self.queue;
  };
  OptimisticBackend.prototype.idle = function () { return this.queue; };
  /* Fresh copy from the server (after queued saves finish). */
  OptimisticBackend.prototype.loadAll = function () {
    var self = this;
    return self.queue.then(function () { return self.remote.loadAll(); }).then(function (d) { self.raw = d; self._persist(); return clone(d); });
  };
  OptimisticBackend.prototype.snapshot = function () { return this.raw ? clone(this.raw) : null; };
  Object.defineProperty(OptimisticBackend.prototype, 'learnReady', { get: function () { return !this.raw || this.raw.learn_ready !== false; } });
  OptimisticBackend.prototype.insert = function (table, rows) {
    var now = nowIso(), db = this.raw, remote = this.remote;
    if (!db[table]) db[table] = [];
    rows = rows.map(function (r) { r = clone(r); r.id = r.id || uid(); r.created_at = now; r.updated_at = now; db[table].push(r); return r; });
    this._persist();
    var send = rows.map(function (r) { var x = clone(r); delete x.created_at; delete x.updated_at; return x; });
    this._send(function () { return remote.insert(table, send); });
    return Promise.resolve(clone(rows));
  };
  OptimisticBackend.prototype.update = function (table, id, patch) {
    var row = this.raw[table].filter(function (r) { return r.id === id; })[0], remote = this.remote;
    if (!row) return Promise.reject(new Error('Record not found'));
    Object.keys(patch).forEach(function (k) { row[k] = patch[k]; }); row.updated_at = nowIso();
    this._persist(); this._send(function () { return remote.update(table, id, patch); });
    return Promise.resolve(clone(row));
  };
  OptimisticBackend.prototype.upsertProgress = function (row) {
    var db = this.raw, now = nowIso(), remote = this.remote;
    var cur = db.progress.filter(function (r) { return r.question_id === row.question_id; })[0];
    if (!cur) { cur = blankProgress(row.question_id); cur.id = uid(); cur.created_at = now; db.progress.push(cur); }
    Object.keys(row).forEach(function (k) { cur[k] = row[k]; }); cur.updated_at = now;
    var full = clone(cur); this._persist();
    this._send(function () { return remote.upsertProgress(full); });
    return Promise.resolve(clone(cur));
  };
  OptimisticBackend.prototype.upsert = function (table, row) {
    var db = this.raw, now = nowIso(), remote = this.remote, key = UPSERT_KEY[table] || 'id';
    if (!db[table]) db[table] = [];
    var cur = db[table].filter(function (r) { return key === 'user_id' ? true : r[key] === row[key]; })[0];
    if (!cur) { cur = { id: uid(), created_at: now }; db[table].push(cur); }
    Object.keys(row).forEach(function (k) { cur[k] = row[k]; }); cur.updated_at = now;
    var full = clone(cur); this._persist(); this._send(function () { return remote.upsert(table, full); });
    return Promise.resolve(clone(cur));
  };
  OptimisticBackend.prototype.saveSettings = function (st) {
    this.raw.settings = clone(st); this._persist(); var remote = this.remote;
    this._send(function () { return remote.saveSettings(st); });
    return Promise.resolve(clone(st));
  };
  OptimisticBackend.prototype.recordPractice = function (p) {
    p = clone(p); p.history_id = p.history_id || uid(); p.revision_id = p.revision_id || uid();
    applyPractice(this.raw, p); this._persist(); var remote = this.remote;
    this._send(function () { return remote.recordPractice(p); });
    return Promise.resolve();
  };

  root.Store = { OptimisticBackend: OptimisticBackend, LocalBackend: LocalBackend, SupabaseBackend: SupabaseBackend, applyPractice: applyPractice, blankProgress: blankProgress, uid: uid };
})(this);
