/* UI: routing and screens. Uses Services only. */
(function () {
  'use strict';
  var S = window.Services, P = window.Planner, D = P.date, TM = S.TOPIC_META;
  var Q = S.Questions, PR = S.Progress, RV = S.Revisions, DP = S.DayPlanner, AN = S.Analytics, H = S.History, LS = S.Learn;
  function $(id) { return document.getElementById(id); }
  var main = $('main'), panel = $('panel'), scrim = $('scrim'), list = $('list'), nav = $('nav'), q = $('q'), seg = $('seg');
  var filter = 'all', diffF = 'all', term = '', trackTab = 'js', openedAt = Date.now(), actRange = 7;

  // ---------- small DOM helpers ----------
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function add(parent) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]); return parent; }
  function btn(label, cls, fn) { var b = el('button', cls || 'btn', label); b.type = 'button'; if (fn) b.onclick = fn; return b; }
  function go(h) { location.hash = h; }
  function fmt(date) { if (!date) return '—'; var d = D.parse(String(date).slice(0, 10)); return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); }
  function fmtLong(date) { return D.parse(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
  function pct(v) { return v == null ? '—' : (Math.round(v * 100) / 100) + '%'; }
  function hm(t) { return String(t || '').slice(0, 5); }
  function toast(msg, err) { var t = $('toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('on'); }, err ? 4000 : 1800); }
  S.notify = toast;
  function card(title, meta, cls) { var c = el('section', 'card' + (cls ? ' ' + cls : '')), h = el('h3', '', title); if (meta) h.appendChild(typeof meta === 'string' ? el('em', '', meta) : meta); c.appendChild(h); return c; }
  function header(kicker, title, acts) { var dh = el('div', 'dh'), l = el('div'); add(l, el('small', '', kicker), el('h1', '', title)); dh.appendChild(l); if (acts) { var a = el('div', 'acts'); acts.forEach(function (b) { a.appendChild(b); }); dh.appendChild(a); } main.appendChild(dh); }
  function kpis(items) { var k = el('div', 'kpis'); items.forEach(function (x) { var c = el(x.onclick ? 'button' : 'div', 'kpi' + (x.onclick ? ' click' : '')); c.style.setProperty('--k', x.color); var t = el('div'); add(t, el('b', '', String(x.value)), el('span', '', x.label)); c.appendChild(t); if (x.onclick) { c.type = 'button'; c.onclick = x.onclick; } k.appendChild(c); }); main.appendChild(k); }
  function ring(v, txt, sub, color) { var r = el('div', 'ring'); r.style.setProperty('--v', Math.max(0, Math.min(100, v || 0))); if (color) r.style.setProperty('--rc', color); var i = el('div'), w = el('div'); add(w, el('b', '', txt), sub ? el('span', '', sub) : null); i.appendChild(w); r.appendChild(i); return r; }
  function bar(v, color) { var b = el('div', 'bar'), s = el('span'); s.style.width = Math.max(0, Math.min(100, v || 0)) + '%'; if (color) s.style.background = color; b.appendChild(s); return b; }
  function empty(msg) { return el('div', 'empty-state', msg); }
  function statusChip(s) { var c = el('span', 'chip st-' + s.toLowerCase(), PR.label(s)); return c; }
  function sessChip(s) { var map = { upcoming: 'Upcoming', in_progress: 'In progress', completed: 'Completed', missed: 'Missed', rescheduled: 'Rescheduled' }; return el('span', 'chip ss-' + s, map[s] || s); }
  function qTag(qq) { var t = el('span', 'tag', qq.topic.toUpperCase() + ' ' + qq.number); t.style.setProperty('--c', TM[qq.topic].color); return t; }
  function qRow(qid, extra, onclick) {
    var qq = Q.get(qid), p = PR.get(qid), b = el('button', 'up'); b.type = 'button';
    b.style.setProperty('--c', TM[qq.topic].color);
    add(b, el('span', 'sdot s-' + p.status.toLowerCase()), qTag(qq), el('span', 'up-t', qq.title));
    if (extra) b.appendChild(typeof extra === 'string' ? el('span', 'up-m', extra) : extra);
    b.appendChild(el('span', 'go', '→'));
    b.onclick = onclick || function () { go('#/q/' + qid); };
    return b;
  }

  // ---------- confidence modal ----------
  function askConfidence(title, current) {
    return new Promise(function (resolve) {
      var m = $('modal'), box = $('modal-box'); box.innerHTML = '';
      add(box, el('h3', '', title), el('p', 'muted', 'How confident are you with this question now?'));
      var g = el('div', 'conf-grid');
      [1, 2, 3, 4, 5].forEach(function (c) {
        var b = btn('', 'conf-btn' + (current === c ? ' on' : ''), function () { close(c); });
        add(b, el('b', '', String(c)), el('span', '', PR.confLabel(c))); g.appendChild(b);
      });
      box.appendChild(g); box.appendChild(btn('Cancel', 'btn ghost', function () { close(null); }));
      m.classList.add('on'); g.querySelector('button').focus();
      function close(v) { m.classList.remove('on'); resolve(v); }
      m.onclick = function (e) { if (e.target === m) close(null); };
    });
  }
  /* Date picker with quick choices and an optional reminder. Resolves to 'YYYY-MM-DD' or null. */
  function askDate(title, def, reminderLabel) {
    return new Promise(function (resolve) {
      var m = $('modal'), box = $('modal-box'), today = D.today(); box.innerHTML = ''; box.className = 'modal-box datebox';
      var chosen = def && def >= today ? def : D.addDays(today, 1);
      var nextMon = D.addDays(today, ((8 - D.dow(today)) % 7) || 7);
      var quick = [['Today', today], ['Tomorrow', D.addDays(today, 1)], ['In 2 days', D.addDays(today, 2)], ['In 3 days', D.addDays(today, 3)], ['Next Monday', nextMon], ['In 1 week', D.addDays(today, 7)]];
      var grid = el('div', 'qdates'), qb = [];
      var preview = el('div', 'dpreview');
      var inp = el('input', 'dinput'); inp.type = 'date'; inp.min = today; inp.value = chosen; inp.setAttribute('aria-label', 'Pick any date');
      function pick(d) { chosen = d; inp.value = d; qb.forEach(function (b) { b.classList.toggle('on', b._d === d); }); preview.textContent = fmtLong(d) + (d === today ? ' (today)' : ' · in ' + D.diffDays(today, d) + (D.diffDays(today, d) === 1 ? ' day' : ' days')); }
      quick.forEach(function (q) { var b = btn('', 'qdate', function () { pick(q[1]); }); b._d = q[1]; add(b, el('b', '', q[0]), el('span', '', D.parse(q[1]).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))); qb.push(b); grid.appendChild(b); });
      inp.onchange = function () { if (inp.value && inp.value >= today) pick(inp.value); };
      var lbl = el('label', 'dlabel'); add(lbl, el('span', '', 'Or pick any date'), inp);
      var remind = null;
      if (reminderLabel !== false && Reminders.supported()) {
        remind = el('input'); remind.type = 'checkbox'; remind.checked = true;
        var rl = el('label', 'dremind'); add(rl, remind, el('span', '', reminderLabel || 'Notify me on that day'));
      }
      var row = el('div', 'acts end');
      add(row, btn('Cancel', 'btn ghost', function () { close(null); }), btn('Save', 'btn', function () { close(chosen); }));
      add(box, el('h3', '', title), grid, lbl, preview, rl || null, row);
      pick(chosen); m.classList.add('on'); (qb.filter(function (b) { return b._d === chosen; })[0] || inp).focus();
      function close(v) {
        m.classList.remove('on'); box.className = 'modal-box';
        if (v && remind && remind.checked) Reminders.enable();
        resolve(v);
      }
      m.onclick = function (e) { if (e.target === m) close(null); };
    });
  }

  /* ---------- Reminders (browser notifications while the site is open) ---------- */
  var Reminders = {
    supported: function () { return 'Notification' in window; },
    on: function () { try { return localStorage.getItem('prep-reminders') === 'on' && Notification.permission === 'granted'; } catch (e) { return false; } },
    enable: function () {
      if (!Reminders.supported()) { toast('This browser does not support notifications', true); return Promise.resolve(false); }
      return Promise.resolve(Notification.permission === 'granted' ? 'granted' : Notification.requestPermission()).then(function (p) {
        var ok = p === 'granted';
        try { localStorage.setItem('prep-reminders', ok ? 'on' : 'off'); } catch (e) { /* ignore */ }
        toast(ok ? 'Reminders on. Keep this site open in a tab to receive them.' : 'Notifications are blocked. Allow them in your browser’s site settings.', !ok);
        if (ok) Reminders.check();
        return ok;
      });
    },
    disable: function () { try { localStorage.setItem('prep-reminders', 'off'); } catch (e) { /* ignore */ } toast('Reminders off'); },
    once: function (key) { try { var k = 'prep-notified:' + key; if (localStorage.getItem(k)) return false; localStorage.setItem(k, '1'); return true; } catch (e) { return false; } },
    send: function (key, title, body, hash) {
      if (!Reminders.once(key)) return;
      try { var n = new Notification(title, { body: body, tag: key }); n.onclick = function () { window.focus(); if (hash) location.hash = hash; n.close(); }; } catch (e) { /* ignore */ }
    },
    /* Session start times, daily revision summary, and rescheduled-day reminders. Each fires once. */
    check: function () {
      if (!S.data || !Reminders.on()) return;
      var today = D.today(), now = new Date(), hhmm = ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2);
      DP.sessionsOn(today).forEach(function (s) {
        var st = DP.sessionStats(s);
        if (st.total && (st.status === 'upcoming' || st.status === 'in_progress') && hm(s.start_time) <= hhmm && hm(s.end_time) > hhmm)
          Reminders.send('session:' + s.id, '' + s.session_title + ' session now', st.pending + ' question' + (st.pending === 1 ? '' : 's') + ' to practise (' + hm(s.start_time) + '–' + hm(s.end_time) + ').', '#/planner');
        if (/^Rescheduled: /.test(s.session_title) && st.pending)
          Reminders.send('resched:' + s.id, 'Rescheduled for today', s.session_title.replace('Rescheduled: ', '') + ': ' + st.pending + ' question(s) moved to today.', '#/planner');
      });
      var c = RV.categories(today), due = c.dueToday.length, over = c.overdue.length;
      if (due + over > 0 && hhmm >= hm(S.Settings.get().study_start_time))
        Reminders.send('revisions:' + today, 'Revisions due today', due + ' due' + (over ? ', ' + over + ' overdue' : '') + '. Open the Revision tracker.', '#/revisions');
    }
  };
  window.Reminders = Reminders;
  function minutesOpen() { return Math.max(1, Math.round((Date.now() - openedAt) / 60000)); }
  function practise(qid, opts) {
    return askConfidence(opts && opts.type === 'revision' ? 'Complete revision' : 'Record practice attempt', PR.get(qid).confidence_level).then(function (c) {
      if (!c) return false;
      var o = { duration: minutesOpen() }; if (opts && opts.type) o.type = opts.type;
      var fn = opts && opts.type === 'revision' ? RV.complete(qid, c, o.duration) : PR.record(qid, c, o);
      return fn.then(function () { toast('Saved: confidence ' + c + ' · next revision ' + fmt(PR.get(qid).next_revision_at)); openedAt = Date.now(); return true; });
    });
  }

  // ---------- sidebar ----------
  var NAV = [
    ['Main', [['dashboard', 'Dashboard', '#/'], ['planner', 'Day Planner', '#/planner'], ['challenge', 'Daily Random Challenge', '#/challenge']]],
    ['Question Tracker', [['all', 'All Questions', '#/list/all'], ['practised', 'Completed', '#/list/practised'], ['confident', 'Confident', '#/list/confident'], ['remaining', 'Remaining', '#/list/remaining']]],
    ['Topics', [['js', 'JavaScript', '#/list/js'], ['ts', 'TypeScript', '#/list/ts'], ['ng', 'Angular', '#/list/ng']]],
    ['Progress Management', [['revisions', 'Revision Tracker', '#/revisions'], ['history', 'Practice History', '#/history'], ['weak', 'Weak Areas', '#/weak'], ['achievements', 'Achievements', '#/achievements'], ['analytics', 'Analytics', '#/analytics'], ['settings', 'Study Plan Settings', '#/settings']]]
  ];
  function renderNav(active) {
    var n = $('sidenav'); n.innerHTML = '';
    var c = AN.counts(), badge = { all: c.total, practised: c.practised, confident: c.confident, remaining: c.remaining, revisions: RV.due().length };
    var ch = LS.challengeStats(LS.challengeOn(D.today())); if (ch) badge.challenge = ch.pending ? ch.done + '/' + ch.total : '✓';
    if (LS.available()) badge.achievements = Object.keys(LS.unlocked()).length + '/' + LS.ACHIEVEMENTS.length;
    NAV.forEach(function (sec) {
      n.appendChild(el('div', 'nav-h', sec[0]));
      sec[1].forEach(function (it) {
        var a = el('a', 'nav-i' + (active === it[0] ? ' on' : '')); a.href = it[2];
        if (TM[it[0]]) { var dt = el('i', 'nav-dot'); dt.style.background = TM[it[0]].color; a.appendChild(dt); }
        a.appendChild(el('span', '', it[1]));
        if (badge[it[0]] != null) a.appendChild(el('em', '', String(badge[it[0]])));
        n.appendChild(a);
      });
    });
  }
  function visible(qq) {
    var s = PR.status(qq.id);
    var okF = filter === 'all' || (filter === 'todo' ? (s === 'NOT_STARTED' || s === 'LEARNING') : qq.topic === filter);
    var okT = !term || (qq.title + ' ' + qq.short + ' ' + qq.say).toLowerCase().indexOf(term) > -1;
    return okF && okT && (diffF === 'all' || qq.difficulty === diffF);
  }
  function renderList(cur) {
    list.innerHTML = ''; var any = false;
    P.TOPICS.forEach(function (t) {
      var items = Q.byTopic(t).filter(visible); if (!items.length) return; any = true;
      list.appendChild(el('div', 'grp', TM[t].name + ' · ' + items.length + ' questions'));
      items.forEach(function (qq) {
        var b = el('button', 'item' + (cur === qq.id ? ' cur' : '')); b.type = 'button';
        b.style.setProperty('--c', TM[t].color); b.setAttribute('data-id', qq.id);
        add(b, el('span', 'n', 'Q' + qq.number), el('span', 't', qq.title), el('span', 'dot s-' + PR.status(qq.id).toLowerCase()));
        list.appendChild(b);
      });
    });
    if (!any) list.appendChild(el('div', 'empty', 'No questions match. Try another word.'));
  }
  function openPanel(on) { panel.classList.toggle('open', on); scrim.classList.toggle('on', on); }
  function updateProg() { var c = AN.counts(); $('prog').textContent = c.practised + ' / ' + c.total + ' practised'; }

  // ---------- Dashboard ----------
  function renderDashboard() {
    var c = AN.counts(), today = D.today(), day = DP.day(today), lastQ = null;
    try { lastQ = localStorage.getItem('prep-last'); } catch (e) { lastQ = null; }
    var acts = [];
    var cur = day.sessions.filter(function (x) { return x.s.id && (x.stats.status === 'in_progress' || x.stats.status === 'upcoming') && x.stats.total; })[0];
    if (cur) acts.push(btn('' + (cur.stats.status === 'in_progress' ? 'Continue' : 'Start') + ' ' + cur.s.session_title, 'btn', function () { startSession(cur.s); }));
    else if (c.remaining > 0) acts.push(btn('Next available session', 'btn', nextAvailable));
    else if (lastQ && Q.get(lastQ)) acts.push(btn('Continue Q' + Q.get(lastQ).number, 'btn', function () { go('#/q/' + lastQ); }));
    acts.push(btn('Day Planner', 'btn ghost', function () { go('#/planner'); }));
    acts.push(btn('Browse', 'btn ghost', function () { openPanel(true); }));
    header('Senior Analyst · Interview Prep', 'Your prep dashboard', acts);
    modeBanner();
    if (LS.available()) main.appendChild(playerBar());
    main.appendChild(paceBar());
    if (RV.previousDayMode()) main.appendChild(yesterdayBar());
    if (!LS.available()) main.appendChild(el('div', 'banner', 'One-time database update needed: run npm run migrate in the site folder (or run supabase/migrations/002 and 003 in the Supabase SQL editor). Your existing progress is not affected.'));
    kpis([
      { icon: '', label: 'Total questions', value: c.total, color: '#6c5ce7', onclick: function () { go('#/list/all'); } },
      { icon: '', label: 'Practised', value: c.practised, color: '#00b894', onclick: function () { go('#/list/practised'); } },
      { icon: '', label: 'Confident', value: c.confident, color: '#fdcb6e', onclick: function () { go('#/list/confident'); } },
      { icon: '', label: 'Remaining', value: c.remaining, color: '#e17055', onclick: function () { go('#/list/remaining'); } }
    ]);
    var g = el('div', 'dgrid'); main.appendChild(g);
    if (LS.available()) g.appendChild(missionsCard());

    // Today's study plan + daily achievement
    var tp = card("Today's study plan", fmt(today));
    if (day.type === 'off' && !day.sessions.length) tp.appendChild(empty('No study scheduled today. Enjoy the break.'));
    else {
      var row = el('div', 'ov');
      add(row, ring(day.pct || 0, day.target ? Math.round(day.pct) + '%' : '—', 'achieved'));
      var lg = el('div', 'legend');
      [['New questions', day.done + ' / ' + day.target], ['Remaining today', Math.max(0, day.target - day.done)], ['Study time', day.actualMinutes + ' / ' + day.plannedMinutes + ' min'], ['Revisions due', day.revisionsDue]].forEach(function (x) { var r = el('div', 'lg'); add(r, el('span', '', x[0]), el('span', '', String(x[1]))); lg.appendChild(r); });
      row.appendChild(lg); tp.appendChild(row);
      var sl = el('div', 'mini-sessions');
      day.sessions.forEach(function (x) { if (x.s.status === 'rescheduled') return; var r = el('div', 'ms'); r.style.setProperty('--c', x.s.topic_id ? TM[x.s.topic_id].color : '#6c5ce7'); add(r, el('i'), el('span', 'ms-t', hm(x.s.start_time) + '  ' + x.s.session_title), el('span', 'ms-c', x.stats.done + '/' + x.stats.total), sessChip(x.stats.status)); sl.appendChild(r); });
      tp.appendChild(sl);
    }
    g.appendChild(tp);
    g.appendChild(revisionCard());
    if (LS.available()) g.appendChild(challengeCard());

    // Overall analytics (existing ring card)
    var ov = card('Overall progress', c.practised + ' of ' + c.total), ob = el('div', 'ov');
    ob.appendChild(ring(c.coverage, Math.round(c.coverage) + '%', 'coverage'));
    var lg2 = el('div', 'legend');
    function legRow(name, color, val) { var r = el('div', 'lg'); r.style.setProperty('--c', color); var a = el('span'); add(a, el('i'), document.createTextNode(name)); add(r, a, el('span', '', val)); lg2.appendChild(r); }
    P.TOPICS.forEach(function (t) { var s = AN.counts(t); legRow(TM[t].name, TM[t].color, s.practised + ' / ' + s.total); });
    if (LS.available()) legRow('Covered via random challenge', '#e84393', String(LS.challengeCovered()));
    legRow('Mastery (confident)', '#fdcb6e', pct(Math.round(c.mastery * 100) / 100));
    var fin = DP.finishDate(); legRow('Projected finish', '#b2bec3', c.remaining === 0 ? 'Done' : (fin ? fmt(fin) : '—'));
    ob.appendChild(lg2); ov.appendChild(ob); g.appendChild(ov);

    // Weekly performance
    var wk = AN.week(today), wc = card('Weekly performance', 'Week of ' + fmt(wk.start));
    wc.appendChild(weekBars(wk));
    var ws = el('div', 'statline');
    add(ws, stat('Planned', wk.planned), stat('Completed', wk.completed), stat('Consistency', wk.consistency == null ? '—' : Math.round(wk.consistency) + '%'), stat('Attempts', wk.attempts), stat('Revisions', wk.revisions), stat('Missed', wk.missed));
    wc.appendChild(ws); g.appendChild(wc);

    // Topics (existing)
    var tc = card('Topic-wise progress', 'Tap to open'), tps = el('div', 'topics');
    P.TOPICS.forEach(function (t) {
      var s = AN.counts(t), v = Math.round(s.coverage), b = el('button', 'tp'); b.type = 'button';
      b.style.setProperty('--c', TM[t].color); b.appendChild(ring(v, v + '%', null, TM[t].color));
      var tx = el('div'); tx.style.flex = '1'; add(tx, el('h4', '', TM[t].name), el('small', '', s.total + ' questions · ' + s.practised + ' practised · ' + s.confident + ' confident'), bar(s.coverage, TM[t].color));
      b.appendChild(tx); b.onclick = function () { go('#/list/' + t); }; tps.appendChild(b);
    });
    tc.appendChild(tps); g.appendChild(tc);

    if (LS.available()) g.appendChild(streakCard());

    // Weak areas
    var wa = AN.weak(), wcard = card('Weak areas', wa.uniqueCount + ' questions'), wl = el('div', 'upn');
    var weakIds = []; wa.lowConfidence.concat(wa.overdue, wa.frequentLow).forEach(function (p) { if (weakIds.indexOf(p.question_id) < 0) weakIds.push(p.question_id); });
    if (!weakIds.length) wl.appendChild(empty('No weak areas yet. They appear once you rate questions 1 or 2, or revisions go overdue.'));
    weakIds.slice(0, 6).forEach(function (id) { wl.appendChild(qRow(id, 'conf ' + (PR.get(id).confidence_level || '—'))); });
    if (weakIds.length > 6) wl.appendChild(btn('View all', 'linkbtn', function () { go('#/weak'); }));
    wcard.appendChild(wl); g.appendChild(wcard);

    // Recent activity
    var rec = AN.recent(6), ra = card('Recent practice activity', H.all().length + ' attempts'), rlist = el('div', 'upn');
    if (!rec.length) rlist.appendChild(empty('No practice recorded yet. Start today’s first session.'));
    rec.forEach(function (h) { rlist.appendChild(qRow(h.question_id, fmt(h.practice_date) + ' · ' + h.practice_type + ' · conf ' + h.confidence_rating)); });
    ra.appendChild(rlist); g.appendChild(ra);

    // Daily learning activity + overall learning activity (actual completion dates)
    g.appendChild(dailyActivityCard());
    g.appendChild(overallActivityCard());

    // Coverage tracker (existing)
    g.appendChild(coverageTracker());
    nav.classList.add('hidden');
  }
  function stat(label, value) { var s = el('div', 'st'); add(s, el('b', '', String(value)), el('span', '', label)); return s; }
  function modeBanner() {
    if (S.backend.mode === 'local') {
      var b = el('div', 'banner'); b.appendChild(el('span', '', 'Local mode: progress is saved in this browser only. Connect Supabase to sync across devices (see README).'));
      main.appendChild(b);
    }
  }
  function coverageTracker() {
    var tk = card('Coverage tracker'), tabs = el('div', 'tktabs');
    P.TOPICS.forEach(function (t) { var s = AN.counts(t); var tb = btn(TM[t].name + ' ' + s.practised + '/' + s.total, 'tkt' + (trackTab === t ? ' on' : ''), function () { trackTab = t; route(); }); tb.style.setProperty('--c', TM[t].color); tabs.appendChild(tb); });
    tk.querySelector('h3').appendChild(tabs); tk.classList.add('wide');
    var tl = el('div', 'tklist');
    Q.byTopic(trackTab).forEach(function (qq) {
      var p = PR.get(qq.id), done = PR.isDone(qq.id), row = el('label', 'tkr' + (done ? ' done' : ''));
      row.style.setProperty('--c', TM[qq.topic].color);
      var cb = el('input'); cb.type = 'checkbox'; cb.checked = done;
      cb.onchange = function () {
        var y = window.scrollY, ly = tl.scrollTop;
        var pr = cb.checked ? practise(qq.id) : (confirm('Move Q' + qq.number + ' back to Learning? Its history is kept.') ? PR.setLearning(qq.id).then(function () { return true; }) : Promise.resolve(false));
        pr.then(function (ok) { if (!ok) cb.checked = !cb.checked; else { route(); window.scrollTo(0, y); var n = document.querySelector('.tklist'); if (n) n.scrollTop = ly; } });
      };
      add(row, cb, el('span', 'tkn', 'Q' + qq.number), el('span', 'tkq', qq.title));
      if (p.status === 'CONFIDENT') row.appendChild(el('span', 'tkc', ''));
      if (p.status === 'LEARNING') row.appendChild(el('span', 'chip st-learning', 'Learning'));
      row.appendChild(btn('Open', 'tko', function (e) { e.preventDefault(); go('#/q/' + qq.id); }));
      tl.appendChild(row);
    });
    tk.appendChild(tl); return tk;
  }

  // ---------- gamification components ----------
  var lastXpPct = null, dailyBy = 'day', overallRange = 30;
  var SER = { js: '#d9731a', ts: '#1b7fa3', ng: '#7a4cc2', revision: '#0f9d76', challenge: '#e84393', planned: '#6c5ce7', total: '#241a3d' };
  function playerBar() {
    var lv = LS.level(), st = LS.streak(), w = el('section', 'player');
    var badge = el('div', 'pl-badge'); add(badge, el('b', '', String(lv.level)), el('span', '', 'LEVEL'));
    var mid = el('div', 'pl-mid');
    var top = el('div', 'pl-top'); add(top, el('b', '', lv.name), el('span', 'muted', lv.next ? lv.xp + ' / ' + lv.next + ' XP · ' + lv.toNext + ' XP to ' + lv.nextName : lv.xp + ' XP · max level'));
    var track = el('div', 'pl-track'), fill = el('span'); fill.style.width = (lastXpPct == null ? lv.pct : lastXpPct) + '%'; track.appendChild(fill);
    requestAnimationFrame(function () { requestAnimationFrame(function () { fill.style.width = lv.pct + '%'; }); }); lastXpPct = lv.pct;
    add(mid, top, track);
    var stk = el('button', 'pl-streak' + (st.today ? ' lit' : '')); stk.type = 'button'; stk.title = 'Current streak · longest ' + st.longest + ' days';
    add(stk, el('b', '', '' + st.current), el('span', '', st.today ? 'day streak · today done' : 'day streak'));
    stk.onclick = function () { go('#/achievements'); };
    var xp = el('div', 'pl-xp'); add(xp, el('b', '', '' + lv.xp), el('span', '', 'total XP'));
    add(w, badge, mid, xp, stk);
    return w;
  }
  /* "Revise yesterday first" bar for the Day Planner, dashboard and revision tracker. */
  function yesterdayBar() {
    var today = D.today(), rows = RV.dayTracker(30).filter(function (r) { return r.date < today; });
    var y = rows[0], older = rows.slice(1).reduce(function (s2, r) { return s2 + r.pending; }, 0), w = el('section', 'yday');
    if (!y) { w.classList.add('idle'); w.appendChild(el('div', 'yd-msg', 'Nothing to revise yet. Everything you cover today comes back tomorrow for one revision.')); return w; }
    var when = y.date === D.addDays(today, -1) ? 'yesterday (' + fmt(y.date) + ')' : 'your last study day (' + fmt(y.date) + ')';
    var done = y.pending === 0, pc = y.covered ? y.revised / y.covered * 100 : 0;
    w.classList.add(done && !older ? 'ok' : 'todo');
    add(w, el('div', 'yd-msg', (done ? 'All ' + y.covered + ' questions from ' + when + ' revised.' + (older ? '' : ' Go ahead with today’s sessions.') : 'Revise ' + when + ' first: ' + y.revised + ' of ' + y.covered + ' questions revised, ' + y.pending + ' to go.') + (older ? ' ' + older + ' still pending from earlier days.' : '')), bar(pc, done ? '#00b894' : '#0f9d76'));
    if (!done || older) { var a2 = el('div', 'sc-acts'); a2.appendChild(btn('Revise now', 'btn', function () { revSkip = {}; go('#/revise'); })); a2.appendChild(btn('Revision tracker', 'btn ghost', function () { go('#/revisions'); })); w.appendChild(a2); }
    return w;
  }
  function dayTrackerCard() {
    var rows = RV.dayTracker(60), c = card('Previous-day revision tracker', 'Each day’s questions and their revision');
    c.classList.add('wide');
    if (!rows.length) { c.appendChild(empty('Nothing covered yet. Each day’s new questions appear here and are revised the next day.')); return c; }
    var LBL = { complete: ['✓ Revised', 'ss-completed'], partial: ['Partly revised', 'ss-in_progress'], due: ['Due today', 'ss-upcoming'], overdue: ['Overdue', 'ss-missed'], tomorrow: ['Revise tomorrow', 'ss-upcoming'] };
    var t = el('table', 'htable click');
    t.innerHTML = '<tr><th>Covered on</th><th>Questions</th><th>Revised</th><th>Pending</th><th>Revised on</th><th>Status</th></tr>';
    rows.forEach(function (r) {
      var tr = el('tr'), l = LBL[r.status];
      tr.innerHTML = '<td>' + esc(fmt(r.date)) + '</td><td>' + r.covered + '</td><td>' + r.revised + '</td><td>' + r.pending + '</td><td>' + esc(r.firstRevised ? fmt(r.firstRevised) + (r.lastRevised !== r.firstRevised ? ' – ' + fmt(r.lastRevised) : '') : '—') + '</td><td><span class="chip ' + l[1] + '">' + l[0] + '</span></td>';
      tr.title = r.pending ? 'Pending: ' + r.pendingIds.map(function (id) { var qx = Q.get(id); return qx.topic.toUpperCase() + ' ' + qx.number; }).join(', ') : 'All revised';
      tr.onclick = function () { go('#/day/' + r.date); };
      t.appendChild(tr);
    });
    var sc = el('div', 'tscroll'); sc.appendChild(t); c.appendChild(sc);
    return c;
  }
  /* Pace status bar: "at your average pace you finish on X" vs the plan's finish date. */
  function paceBar() {
    var p = AN.pace(), w = el('section', 'pace'), msg, tone = 'ok';
    var cov = p.total ? p.covered / p.total * 100 : 0;
    var head = el('div', 'pace-top');
    if (p.done) { msg = 'All ' + p.total + ' questions covered. Keep your revisions going!'; tone = 'done'; }
    else if (!p.avg && !p.covered) { msg = 'Practise your first question to see when you will finish. Plan finish: ' + (p.planFinish ? fmtLong(p.planFinish) : '—') + '.'; tone = 'start'; }
    else if (!p.avg) { msg = 'No new questions in the last 7 days. Do ' + (p.neededPerDay || '—') + ' a day to finish by the plan date (' + (p.planFinish ? fmtLong(p.planFinish) : '—') + ').'; tone = 'behind'; }
    else {
      var avg = Math.round(p.avg * 10) / 10;
      msg = 'At your average pace (' + avg + ' new/day) you will cover all ' + p.total + ' questions by ' + fmtLong(p.paceFinish) + '.';
      if (p.diff == null) tone = 'ok';
      else if (p.diff > 0) { tone = 'ahead'; msg += ' ' + p.diff + ' day' + (p.diff === 1 ? '' : 's') + ' ahead of plan. Keep it up!'; }
      else if (p.diff < 0) { tone = 'behind'; msg += ' ' + (-p.diff) + ' day' + (p.diff === -1 ? '' : 's') + ' behind plan: do ' + p.neededPerDay + ' a day to catch up.'; }
      else msg += ' Right on plan.';
    }
    w.classList.add('t-' + tone);
    head.appendChild(el('div', 'pace-msg', msg)); w.appendChild(head);
    var track = el('div', 'pace-track'), fill = el('span'); fill.style.width = cov + '%'; track.appendChild(fill); w.appendChild(track);
    var meta = el('div', 'pace-meta');
    add(meta, el('span', '', p.covered + ' / ' + p.total + ' covered (' + Math.round(cov) + '%)' + (LS.available() && LS.challengeCovered() ? ', incl. ' + LS.challengeCovered() + ' from challenges' : '')), el('span', '', p.remaining + ' remaining'),
      el('span', '', 'Today: ' + p.today + ' new' + (LS.available() && LS.challengeCovered(D.today()) ? ' (' + LS.challengeCovered(D.today()) + ' from challenge)' : '')), p.planFinish && !p.done ? el('span', '', 'Plan finish: ' + fmt(p.planFinish)) : null,
      p.neededPerDay && !p.done ? el('span', '', 'Needed: ' + p.neededPerDay + '/day') : null);
    w.appendChild(meta);
    return w;
  }
  function missionsCard() {
    var ms = LS.missions(), done = ms.filter(function (m) { return m.ok; }).length, c = card('Daily missions', done + ' / ' + ms.length + ' complete');
    var l = el('div', 'missions');
    ms.forEach(function (m) {
      var r = el('a', 'mission' + (m.ok ? ' ok' : m.none ? ' idle' : '')); r.href = m.href;
      var t = el('div', 'mi-t'); add(t, el('span', 'mi-i mk-' + m.icon, m.ok ? '✓' : ''), el('span', '', m.text), el('em', '', m.none ? 'none due' : Math.min(m.done, m.target) + ' / ' + m.target));
      r.appendChild(t);
      if (m.sub) r.appendChild(el('div', 'mi-sub', m.sub));
      if (!m.none) r.appendChild(bar(m.target ? m.done / m.target * 100 : 0, m.ok ? '#00b894' : '#6c5ce7'));
      l.appendChild(r);
    });
    c.appendChild(l);
    c.appendChild(el('p', 'muted small', 'Missions reset at midnight on this device. Extra questions are always welcome.'));
    return c;
  }
  function revisionCard() {
    var today = D.today(), due = RV.due(today), r = LS.available() ? LS.revisionToday(today) : { total: due.length, completed: 0, pending: due.length, overdue: RV.categories().overdue.length, missed: 0, upcoming: RV.categories().upcoming.length, pct: null };
    var rc = card('Revision due today', r.pending + ' pending');
    var nums = el('div', 'statline');
    add(nums, stat('Due today', r.total), stat('Completed', r.completed), stat('Pending', r.pending), stat('Overdue', r.overdue + r.missed), stat('Upcoming', r.upcoming), stat('Complete', r.pct == null ? '—' : Math.round(r.pct) + '%'));
    rc.appendChild(nums); rc.appendChild(bar(r.pct || 0, SER.revision));
    var rl = el('div', 'upn');
    if (!due.length) {
      var nxt = RV.categories().upcoming[0];
      rl.appendChild(empty(r.completed ? 'All of today’s revisions are done. ' : nxt ? 'Nothing due today. Next revision: ' + fmt(nxt.revision_date) + '.' : 'No revisions yet. Practise a question and rate your confidence; its revision is scheduled automatically.'));
    }
    due.slice(0, 5).forEach(function (x) { rl.appendChild(qRow(x.question_id, (x.revision_date < today ? 'Overdue · ' : '') + 'conf ' + (PR.get(x.question_id).confidence_level || '—'))); });
    rc.appendChild(rl);
    var a = el('div', 'sc-acts');
    if (due.length) a.appendChild(btn('Start daily revision', 'btn', function () { revSkip = {}; go('#/revise'); }));
    a.appendChild(btn('Revision tracker', 'btn ghost', function () { go('#/revisions'); }));
    rc.appendChild(a);
    return rc;
  }
  function challengeCard() {
    var c = LS.challengeOn(D.today()), st = LS.challengeStats(c), cc = card('Daily Random Challenge', c ? (c.status === 'completed' ? 'Completed' : st.done + ' / ' + st.total) : '');
    cc.classList.add('chcard');
    if (!c) { cc.appendChild(empty('No questions are available for today’s challenge.')); return cc; }
    var row = el('div', 'ch-row');
    add(row, ring(st.pct, st.done + '/' + st.total, 'done', SER.challenge));
    var info = el('div', 'legend');
    [['Questions', st.total + ' random'], ['Different from today’s plan', '✓'], ['XP reward', st.xp + ' XP'], ['Earned', st.earned + ' XP']].forEach(function (x) { var r = el('div', 'lg'); add(r, el('span', '', x[0]), el('span', '', String(x[1]))); info.appendChild(r); });
    row.appendChild(info); cc.appendChild(row);
    var chips = el('div', 'ch-chips');
    LS.challengeQs(c.id).forEach(function (q) { var qq = Q.get(q.question_id), t = qTag(qq); t.classList.add(q.completion_status !== 'pending' ? 'done' : 'todo'); chips.appendChild(t); });
    cc.appendChild(chips);
    var a = el('div', 'sc-acts');
    a.appendChild(btn(c.status === 'completed' ? 'View challenge' : c.started_at ? 'Continue challenge' : 'Start challenge', c.status === 'completed' ? 'btn ghost' : 'btn', function () { chSkip = {}; go(c.status === 'completed' ? '#/challenge' : '#/challenge/run'); }));
    cc.appendChild(a);
    return cc;
  }
  function streakCard() {
    var st = LS.streak(), u = LS.unlocked(), c = card('Streak & achievements', Object.keys(u).length + ' / ' + LS.ACHIEVEMENTS.length + ' badges');
    var nums = el('div', 'statline'); add(nums, stat('Current streak', st.current + ' d'), stat('Longest', st.longest + ' d'), stat('Today', st.today ? '✓ counted' : 'not yet'));
    c.appendChild(nums);
    c.appendChild(heatmap(10));
    var b = el('div', 'badges mini');
    LS.ACHIEVEMENTS.forEach(function (a) { if (u[a[0]]) b.appendChild(badgeEl(a, u[a[0]])); });
    if (!b.children.length) b.appendChild(el('p', 'muted small', 'Your first badge unlocks when you practise your first question.'));
    c.appendChild(b);
    c.appendChild(btn('All achievements →', 'linkbtn', function () { go('#/achievements'); }));
    return c;
  }
  function badgeEl(a, at) {
    var b = el('div', 'badge' + (at ? ' on' : '')); b.title = a[3] + (at ? ' · unlocked ' + fmt(at) : ' · locked');
    add(b, el('span', 'bi', a[1]), el('b', '', a[2]), el('small', '', at ? 'Unlocked ' + fmt(at) : a[3]));
    return b;
  }
  /* Calendar heatmap: weeks as columns, Mon..Sun rows. Darker = more activity; ring = streak day; red dot = missed. */
  function heatmap(weeks) {
    var today = D.today(), start = D.addDays(D.weekStart(today), -7 * (weeks - 1)), q = LS.qualifyingDates(), first = LS.firstDate();
    var counts = {}; LS.activities().forEach(function (a) { counts[a.date] = (counts[a.date] || 0) + 1; });
    var w = el('div', 'heat'), grid = el('div', 'heat-grid'); grid.style.gridTemplateColumns = 'repeat(' + weeks + ', 1fr)';
    for (var r = 0; r < 7; r++) for (var c2 = 0; c2 < weeks; c2++) {
      var d = D.addDays(start, c2 * 7 + r), n = counts[d] || 0, cell = el('span', 'hc');
      if (d > today) cell.classList.add('fut');
      else {
        cell.style.setProperty('--a', n ? Math.min(1, 0.25 + n / 20) : 0);
        if (q[d]) cell.classList.add('q'); else if (first && d >= first && d < today) cell.classList.add('miss');
      }
      cell.title = fmt(d) + ': ' + n + ' completions' + (q[d] ? ' · streak day' : (first && d >= first && d < today ? ' · missed' : ''));
      (function (dd) { cell.onclick = function () { if (dd <= today) go('#/day/' + dd); }; })(d);
      grid.appendChild(cell);
    }
    w.appendChild(grid);
    var lg = el('div', 'heat-lg'); add(lg, el('span', '', 'Less'), el('i', 'hc'), el('i', 'hc l2'), el('i', 'hc l3'), el('span', '', 'More'), el('i', 'hc q'), el('span', '', 'Streak day'), el('i', 'hc miss'), el('span', '', 'Missed'));
    w.appendChild(lg);
    return w;
  }
  function rangeTabs(opts, cur, set) { var t = el('div', 'tktabs'); opts.forEach(function (o) { t.appendChild(btn(o[1], 'tkt' + (cur === o[0] ? ' on' : ''), function () { set(o[0]); var y = window.scrollY; route(); window.scrollTo(0, y); })); }); return t; }
  function dailyActivityCard() {
    var n = dailyBy === 'day' ? 14 : dailyBy === 'week' ? 84 : 182;
    var rows = LS.bucket(LS.range(n), dailyBy), c = card('Daily learning activity');
    c.classList.add('wide');
    c.querySelector('h3').appendChild(rangeTabs([['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']], dailyBy, function (v) { dailyBy = v; }));
    c.appendChild(stackChart(rows, [{ k: 'newJs', n: 'JavaScript new', c: SER.js }, { k: 'newTs', n: 'TypeScript new', c: SER.ts }, { k: 'newNg', n: 'Angular new', c: SER.ng }, { k: 'revision', n: 'Revision', c: SER.revision }, { k: 'challenge', n: 'Random challenge', c: SER.challenge }], dailyBy));
    return c;
  }
  function overallActivityCard() {
    var rows = LS.range(overallRange), by = rows.length > 60 ? 'week' : 'day';
    var c = card('Overall learning activity'); c.classList.add('wide');
    c.querySelector('h3').appendChild(rangeTabs([[7, '7 days'], [30, '30 days'], [90, '90 days'], ['all', 'All time']], overallRange, function (v) { overallRange = v; }));
    c.appendChild(stackChart(LS.bucket(rows, by), [{ k: 'planned', n: 'Planned new learning', c: SER.planned }, { k: 'revision', n: 'Revision', c: SER.revision }, { k: 'challenge', n: 'Random challenge', c: SER.challenge }], by, { line: { k: 'total', n: 'Total activity', c: SER.total } }));
    return c;
  }
  /* Stacked columns with an optional total line, tooltips and a table view. */
  function stackChart(data, series, by, opt) {
    opt = opt || {};
    var n = data.length, wrap = el('div', 'chart');
    var totals = data.map(function (d) { return series.reduce(function (a, s) { return a + (d[s.k] || 0); }, 0); });
    var max = Math.max(4, Math.max.apply(null, totals.concat(opt.line ? data.map(function (d) { return d[opt.line.k] || 0; }) : [0])));
    wrap.appendChild(legend(series.map(function (s) { return [s.n, s.c]; }).concat(opt.line ? [[opt.line.n, opt.line.c]] : [])));
    var W = 720, Hh = 180, padL = 28, padB = 22, cw = (W - padL) / Math.max(1, n), bw = Math.max(4, Math.min(34, cw * 0.62));
    function lbl(d) { return by === 'month' ? D.parse(d.date + '-01').toLocaleDateString(undefined, { month: 'short' }) : by === 'week' ? 'w/c ' + d.date.slice(8) + '/' + d.date.slice(5, 7) : n <= 7 ? D.parse(d.date).toLocaleDateString(undefined, { weekday: 'short' }) : d.date.slice(8) + '/' + d.date.slice(5, 7); }
    var svg = '<svg viewBox="0 0 ' + W + ' ' + (Hh + padB) + '" class="svgc" role="img" aria-label="Learning activity chart">';
    var step = Math.ceil(max / 4);
    for (var gy = 0; gy <= max; gy += step) { var y = Hh - gy / max * (Hh - 10); svg += '<line x1="' + padL + '" x2="' + W + '" y1="' + y + '" y2="' + y + '" class="grid"/><text x="' + (padL - 6) + '" y="' + (y + 4) + '" class="ax" text-anchor="end">' + gy + '</text>'; }
    var pts = [];
    data.forEach(function (d, i) {
      var x = padL + i * cw + (cw - bw) / 2, base = Hh, segs = series.filter(function (s) { return d[s.k] > 0; });
      segs.forEach(function (s, si) {
        var h = d[s.k] / max * (Hh - 10);
        if (si === segs.length - 1) svg += '<path d="' + roundTop(x, base - h, bw, h, 4) + '" fill="' + s.c + '"/>';
        else svg += '<rect x="' + x + '" y="' + (base - h + 2) + '" width="' + bw + '" height="' + Math.max(0, h - 2) + '" fill="' + s.c + '"/>';
        base -= h;
      });
      if (opt.line) pts.push((padL + i * cw + cw / 2) + ',' + (Hh - (d[opt.line.k] || 0) / max * (Hh - 10)));
      var show = n <= 14 || i % Math.ceil(n / 10) === 0 || i === n - 1;
      if (show) svg += '<text x="' + (padL + i * cw + cw / 2) + '" y="' + (Hh + 16) + '" class="ax" text-anchor="middle">' + esc(lbl(d)) + '</text>';
      svg += '<rect class="hit" data-i="' + i + '" x="' + (padL + i * cw) + '" y="0" width="' + cw + '" height="' + Hh + '" fill="transparent"/>';
    });
    if (opt.line && pts.length > 1) svg += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + opt.line.c + '" stroke-width="2" stroke-linejoin="round" opacity=".75" pointer-events="none"/>';
    svg += '</svg>';
    var holder = el('div'); holder.innerHTML = svg; wrap.appendChild(holder);
    holder.querySelectorAll('.hit').forEach(function (r) {
      var d = data[+r.getAttribute('data-i')];
      r.addEventListener('mousemove', function (e) { showTip(e, '<b>' + esc(by === 'day' ? fmt(d.date) : lbl(d)) + '</b><br>' + series.map(function (s) { return '<i style="background:' + s.c + '"></i>' + esc(s.n) + ': ' + (d[s.k] || 0); }).join('<br>') + (opt.line ? '<br>' + esc(opt.line.n) + ': ' + (d[opt.line.k] || 0) : '')); });
      r.addEventListener('mouseleave', hideTip);
      if (by === 'day') { r.style.cursor = 'pointer'; r.addEventListener('click', function () { hideTip(); go('#/day/' + d.date); }); }
    });
    var det = el('details', 'tableview'); det.appendChild(el('summary', '', 'Show as table'));
    var tb = el('table'); tb.innerHTML = '<tr><th>' + (by === 'day' ? 'Date' : by === 'week' ? 'Week of' : 'Month') + '</th>' + series.map(function (s) { return '<th>' + esc(s.n) + '</th>'; }).join('') + (opt.line ? '<th>' + esc(opt.line.n) + '</th>' : '') + '</tr>' +
      data.map(function (d) { return '<tr><td>' + esc(d.date) + '</td>' + series.map(function (s) { return '<td>' + (d[s.k] || 0) + '</td>'; }).join('') + (opt.line ? '<td>' + (d[opt.line.k] || 0) + '</td>' : '') + '</tr>'; }).join('');
    det.appendChild(tb); wrap.appendChild(det);
    return wrap;
  }

  /* ---------- one-question-at-a-time runner (revision and challenge) ---------- */
  function runner(o) {
    var qq = Q.get(o.qid), color = TM[qq.topic].color, started = new Date().toISOString(), t0 = Date.now(), chosen = null;
    header(o.kicker, o.title, [btn('← ' + o.backLabel, 'btn ghost', o.back)]);
    var pr = el('div', 'run-prog'); add(pr, el('span', '', o.progress), bar(o.pct, o.color || color)); main.appendChild(pr);
    var c = el('section', 'card run-card'); c.style.setProperty('--c', color);
    var tags = el('div', 'pillrow'); add(tags, qTag(qq), el('span', 'chip diff-' + qq.difficulty.toLowerCase(), qq.difficulty), statusChip(PR.status(qq.id)), o.meta ? el('span', 'chip ss-upcoming', o.meta) : null);
    add(c, tags, el('h2', 'qtitle', 'Q' + qq.number + '. ' + qq.title), el('p', 'muted', 'Answer it in your head or out loud first. Then show the answer and rate yourself honestly.'));
    var ans = el('div', 'run-ans hidden');
    var sa = el('div', 'block answer'); sa.style.setProperty('--c', color); add(sa, el('h4', '', 'Simple answer'), el('p', '', qq.short));
    var kp = el('div', 'block'); kp.style.setProperty('--c', color); var ul = el('ul'); qq.points.forEach(function (t) { ul.appendChild(el('li', '', t)); }); add(kp, el('h4', '', 'Key points'), ul);
    var sy = el('div', 'block'); sy.style.setProperty('--c', color); add(sy, el('h4', '', 'What to say'), el('div', 'say', qq.say));
    add(ans, sa, kp, sy);
    if (window.INSHORT && window.INSHORT[qq.id]) { var ib = el('div', 'block inshort'); ib.style.setProperty('--c', color); add(ib, el('h4', '', 'In short'), inShort(qq)); ans.appendChild(ib); }
    var link = el('a', 'linkbtn', 'Open the full question →'); link.href = '#/q/' + qq.id; ans.appendChild(link);
    var reveal = btn('Show answer', 'btn ghost reveal', function () { var h = ans.classList.toggle('hidden'); reveal.textContent = h ? 'Show answer' : 'Hide answer'; });
    add(c, reveal, ans);
    var rate = el('div', 'run-rate'); rate.appendChild(el('div', 'rr-h', 'How confident are you now?'));
    var g = el('div', 'conf-grid'), cbs = [];
    [1, 2, 3, 4, 5].forEach(function (k) { var b = btn('', 'conf-btn', function () { chosen = k; cbs.forEach(function (x, i) { x.classList.toggle('on', i + 1 === k); }); done.disabled = false; }); add(b, el('b', '', String(k)), el('span', '', PR.confLabel(k))); cbs.push(b); g.appendChild(b); });
    rate.appendChild(g);
    var acts = el('div', 'acts run-acts');
    var done = btn('✓ ' + (o.doneLabel || 'Mark completed'), 'btn', function () { finish(false); }); done.disabled = true;
    var needs = btn('↻ ' + (o.needsLabel || 'Needs more practice'), 'btn ghost', function () { finish(true); });
    var skip = btn('Next question →', 'btn ghost', function () { o.onSkip(); });
    add(acts, done, needs, o.onSkip ? skip : null);
    add(rate, acts, el('p', 'muted small', (o.needsLabel || 'Needs more practice') + ' saves the attempt (confidence 2 or lower) and brings the question back tomorrow. Next question leaves this one pending.'));
    c.appendChild(rate); main.appendChild(c);
    function finish(n) {
      [done, needs, skip].forEach(function (b) { b.disabled = true; });
      o.onDone(n ? Math.min(chosen || 2, 2) : chosen, n, started, Math.max(1, Math.min(120, Math.round((Date.now() - t0) / 60000))));
    }
    nav.classList.add('hidden'); window.scrollTo(0, 0);
  }
  var revSkip = {}, chSkip = {};
  function renderRevise() {
    var today = D.today(), queue = RV.due(today).filter(function (r) { return !revSkip[r.question_id]; }), t = LS.available() ? LS.revisionToday(today) : null;
    if (!queue.length) {
      header('Daily revision', 'Daily revision', [btn('← Revision tracker', 'btn ghost', function () { go('#/revisions'); })]);
      var skipped = RV.due(today).length, box = el('div', 'estate');
      if (skipped) add(box, el('div', 'ei', ''), el('h3', '', skipped + ' revision' + (skipped === 1 ? '' : 's') + ' skipped'), el('p', 'muted', 'Skipped revisions stay pending (and overdue tomorrow). They are never marked completed for you.'), btn('Go through skipped ones', 'btn', function () { revSkip = {}; route(); }));
      else add(box, el('div', 'ei', ''), el('h3', '', t && t.completed ? 'Daily revision complete' : 'Nothing due right now'), el('p', 'muted', t && t.completed ? t.completed + ' revision' + (t.completed === 1 ? '' : 's') + ' completed today. Next ones are scheduled from your latest confidence.' : 'New revisions appear here when they are due.'), btn('Back to dashboard', 'btn ghost', function () { go('#/'); }));
      main.appendChild(box); nav.classList.add('hidden'); return;
    }
    var r = queue[0], total = t ? t.total : queue.length, doneN = t ? t.completed : 0;
    runner({ kicker: 'Daily revision', title: RV.previousDayMode() ? 'Revise yesterday’s questions from memory' : 'Revise from memory', backLabel: 'Revision tracker', back: function () { go('#/revisions'); }, qid: r.question_id,
      progress: 'Revision ' + (doneN + 1) + ' of ' + total + ' · ' + queue.length + ' left', pct: total ? doneN / total * 100 : 0, color: SER.revision,
      meta: (H.forQuestion(r.question_id).length ? 'Covered ' + fmt(H.forQuestion(r.question_id).slice(-1)[0].practice_date) + ' · ' : '') + (r.revision_date < today ? 'overdue since ' + fmt(r.revision_date) : 'due today'), doneLabel: 'Complete revision',
      onSkip: function () { revSkip[r.question_id] = true; route(); },
      onDone: function (c, needs, startedAt, minutes) {
        var p = LS.available() ? LS.completeRevision(r.question_id, c, { needsPractice: needs, startedAt: startedAt, duration: minutes }) : RV.complete(r.question_id, c, minutes);
        p.then(function () { toast('Revision saved · next on ' + fmt(PR.get(r.question_id).next_revision_at)); route(); });
      } });
  }
  function renderChallenge(sub) {
    var c = LS.challengeOn(D.today());
    if (!LS.available()) { header('Daily random challenge', 'Daily Random Challenge'); main.appendChild(el('div', 'banner', 'One-time database update needed: run npm run migrate in the site folder (or run supabase/migrations/002 and 003 in the Supabase SQL editor). Your existing progress is not affected.')); nav.classList.add('hidden'); return; }
    if (!c) { header('Daily random challenge', 'Daily Random Challenge'); main.appendChild(empty('No questions are available for a challenge today.')); nav.classList.add('hidden'); return; }
    var qs = LS.challengeQs(c.id), st = LS.challengeStats(c);
    if (sub === 'run' && c.status !== 'completed') {
      var queue = qs.filter(function (q) { return q.completion_status === 'pending' && !chSkip[q.question_id]; });
      if (!queue.length) { chSkip = {}; queue = qs.filter(function (q) { return q.completion_status === 'pending'; }); }
      var cq = queue[0];
      if (!c.started_at) LS.startChallenge(c);
      runner({ kicker: 'Daily Random Challenge · ' + fmtLong(D.today()), title: 'Challenge question ' + cq.display_order + ' of ' + st.total, backLabel: 'Challenge overview', back: function () { go('#/challenge'); }, qid: cq.question_id,
        progress: st.done + ' of ' + st.total + ' done · ' + st.xp + ' XP on offer', pct: st.pct, color: SER.challenge, meta: PR.isDone(cq.question_id) ? 'Already covered · extra practice' : 'New question',
        doneLabel: 'Mark completed', needsLabel: 'Needs improvement',
        onSkip: queue.length > 1 ? function () { chSkip[cq.question_id] = true; route(); } : null,
        onDone: function (conf, needs, startedAt, minutes) {
          LS.completeChallengeQ(c, cq, conf, { needsImprovement: needs, startedAt: startedAt, duration: minutes }).then(function (finished) {
            if (finished) go('#/challenge'); else route();
          });
        } });
      return;
    }
    header('Daily random challenge', 'Daily Random Challenge', [c.status === 'completed' ? null : btn(c.started_at ? 'Continue challenge' : 'Start challenge', 'btn', function () { chSkip = {}; go('#/challenge/run'); })].filter(Boolean));
    kpis([
      { icon: '', label: 'Questions', value: st.total, color: SER.challenge },
      { icon: '', label: 'Completed', value: st.done + ' / ' + st.total, color: '#00b894' },
      { icon: '', label: 'XP earned / on offer', value: st.earned + ' / ' + st.xp, color: '#fdcb6e' },
      { icon: '', label: 'Status', value: c.status === 'completed' ? 'Completed' : c.started_at ? 'In progress' : 'Not started', color: '#6c5ce7' }
    ]);
    if (c.status === 'completed') main.appendChild(el('div', 'ahead', 'Challenge completed ' + (c.completed_at ? 'at ' + new Date(c.completed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '') + '. A new one is ready tomorrow.'));
    var box = card('Today’s 5 questions', 'Random · never in today’s planned sessions'), l = el('div', 'upn');
    qs.forEach(function (q, i) {
      var tag = q.completion_status === 'completed' ? '✓ completed · conf ' + q.confidence_level : q.completion_status === 'needs_improvement' ? '↻ needs improvement · conf ' + q.confidence_level : 'pending';
      l.appendChild(qRow(q.question_id, tag, c.status === 'completed' || q.completion_status !== 'pending' ? null : function () { chSkip = {}; qs.slice(0, i).forEach(function (x) { if (x.completion_status === 'pending') chSkip[x.question_id] = true; }); go('#/challenge/run'); }));
    });
    box.appendChild(l); main.appendChild(box);
    main.appendChild(el('p', 'muted small', 'Rules: 2 JavaScript, 1 TypeScript and 2 Angular questions, picked at random from questions you have not covered yet. If a topic runs out, its slots go to the other topics. The same 5 stay all day. ' +
      'XP: ' + LS.CONFIG.xp.challenge_question + ' per question + ' + LS.CONFIG.xp.challenge_bonus + ' bonus for all five.'));
    var past = S.data.challenges.filter(function (x) { return x.challenge_date < D.today(); }).sort(function (a, b) { return a.challenge_date < b.challenge_date ? 1 : -1; }).slice(0, 14);
    if (past.length) {
      var hc = card('Challenge history', S.data.challenges.filter(function (x) { return x.status === 'completed'; }).length + ' completed'), t = el('table', 'htable');
      t.innerHTML = '<tr><th>Date</th><th>Done</th><th>Status</th><th>XP</th></tr>' + past.map(function (x) { var s = LS.challengeStats(x); return '<tr><td><a href="#/day/' + esc(x.challenge_date) + '">' + esc(fmt(x.challenge_date)) + '</a></td><td>' + s.done + ' / ' + s.total + '</td><td>' + esc(x.status === 'completed' ? 'Completed' : 'Not finished') + '</td><td>' + s.earned + '</td></tr>'; }).join('');
      var sc = el('div', 'tscroll'); sc.appendChild(t); hc.appendChild(sc); main.appendChild(hc);
    }
    nav.classList.add('hidden');
  }
  function renderAchievements() {
    header('Progress management', 'Achievements');
    if (!LS.available()) { main.appendChild(el('div', 'banner', 'One-time database update needed: run npm run migrate in the site folder (or run supabase/migrations/002 and 003 in the Supabase SQL editor). Your existing progress is not affected.')); nav.classList.add('hidden'); return; }
    main.appendChild(playerBar());
    var st = LS.streak(), rs = LS.revisionStreak(), first = LS.firstDate(), q = LS.qualifyingDates(), missed = 0;
    if (first) for (var d = first; d < D.today(); d = D.addDays(d, 1)) if (!q[d]) missed++;
    kpis([
      { icon: '', label: 'Current streak', value: st.current + ' days', color: '#e17055' },
      { icon: '', label: 'Longest streak', value: st.longest + ' days', color: '#fdcb6e' },
      { icon: '', label: 'Revision streak', value: rs.current + ' days', color: SER.revision },
      { icon: '', label: 'Missed days', value: missed, color: '#d63031' }
    ]);
    var hm2 = card('Streak calendar', 'Last 20 weeks · tap a day'); hm2.classList.add('wide'); hm2.appendChild(heatmap(20));
    hm2.appendChild(el('p', 'muted small', 'A day counts when you hit all daily topic targets, finish the day’s due revisions, or complete the random challenge. Opening the app does not count.'));
    main.appendChild(hm2);
    var u = LS.unlocked(), bc = card('Badges', Object.keys(u).length + ' / ' + LS.ACHIEVEMENTS.length + ' unlocked'), b = el('div', 'badges');
    LS.ACHIEVEMENTS.forEach(function (a) { b.appendChild(badgeEl(a, u[a[0]])); }); bc.appendChild(b); main.appendChild(bc);
    var g = el('div', 'dgrid');
    var lc = card('Levels'), lt = el('table', 'htable'), lv = LS.level();
    lt.innerHTML = '<tr><th>Level</th><th>Name</th><th>XP needed</th></tr>' + LS.CONFIG.levels.map(function (x, i) { return '<tr' + (lv.level === i + 1 ? ' class="cur"' : '') + '><td>' + (i + 1) + '</td><td>' + esc(x[1]) + '</td><td>' + x[0] + '</td></tr>'; }).join('');
    lc.appendChild(lt);
    var xp = LS.CONFIG.xp; lc.appendChild(el('p', 'muted small', 'XP: new question ' + xp.new_question + ' · revision ' + xp.revision + ' · challenge question ' + xp.challenge_question + ' · all 5 challenge questions +' + xp.challenge_bonus + ' · all daily topic targets +' + xp.daily_targets_bonus + ' · all due revisions done +' + xp.revision_target_bonus + '. Each is awarded once per record.'));
    var xc = card('XP history', S.data.xp.length + ' awards'), xt = el('table', 'htable');
    var NAMES = { 'new': 'New question', rev: 'Revision', ch: 'Challenge question', chbonus: 'Challenge bonus', targets: 'Daily targets bonus', revtarget: 'Revision target bonus' };
    xt.innerHTML = '<tr><th>Date</th><th>For</th><th>XP</th></tr>' + S.data.xp.slice().sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; }).slice(0, 40).map(function (t) { var k = t.award_key.split(':')[0], qid = k === 'new' ? t.award_key.split(':')[1] : k === 'ch' ? t.award_key.split(':')[2] : null; return '<tr><td>' + esc(fmt(t.award_date)) + '</td><td>' + esc(NAMES[k] || k) + (qid && Q.get(qid) ? ' · ' + esc(Q.get(qid).topic.toUpperCase() + ' ' + Q.get(qid).number) : '') + '</td><td>+' + t.xp_amount + '</td></tr>'; }).join('');
    if (!S.data.xp.length) xc.appendChild(empty('No XP yet. Complete a question to earn your first 10 XP.')); else { var sc = el('div', 'tscroll'); sc.appendChild(xt); xc.appendChild(sc); }
    add(g, lc, xc); main.appendChild(g);
    nav.classList.add('hidden');
  }
  function renderDay(date) {
    date = date || D.today();
    var r = LS.dayRow(date), acts = LS.activitiesOn(date);
    header('Daily tracker', fmtLong(date), [btn('← Previous', 'btn ghost', function () { go('#/day/' + D.addDays(date, -1)); }), btn('Next →', 'btn ghost', function () { go('#/day/' + D.addDays(date, 1)); }), btn('Day Planner', 'btn ghost', function () { go('#/planner/' + date); })]);
    kpis([
      { icon: '', label: 'New unique questions', value: r.newUnique, color: SER.planned },
      { icon: '', label: 'Revisions completed', value: r.revision, color: SER.revision },
      { icon: '', label: 'Challenge questions', value: r.challenge, color: SER.challenge },
      { icon: '', label: 'XP earned', value: r.xp, color: '#fdcb6e' }
    ]);
    kpis([
      { icon: '', label: 'Sessions completed', value: r.sessions, color: '#6c5ce7' },
      { icon: '', label: 'Daily target achievement', value: r.achievement == null ? '—' : Math.round(r.achievement) + '%', color: '#0984e3' },
      { icon: '', label: 'Study time', value: r.minutes + ' min', color: '#00b894' },
      { icon: '', label: 'Streak', value: r.streak ? 'Counted' : 'Not counted', color: '#e17055' }
    ]);
    var c = card('Learning history', acts.length + ' completions'), l = el('div', 'upn');
    if (!acts.length) l.appendChild(empty('Nothing completed on this day.'));
    var TYPE = { planned: 'Planned', revision: 'Revision', challenge: 'Challenge' };
    acts.sort(function (a, b) { return (a.row.completed_at || a.row.created_at || '') < (b.row.completed_at || b.row.created_at || '') ? -1 : 1; }).forEach(function (a) {
      var t = a.row.completed_at || a.row.created_at, time = t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ' : '';
      l.appendChild(qRow(a.qid, time + TYPE[a.type] + (a.newCoverage ? ' · new' : '') + ' · conf ' + (a.conf || '—') + (a.status === 'needs_practice' ? ' · needs practice' : '') + (a.xp ? ' · +' + a.xp + ' XP' : '')));
    });
    c.appendChild(l); main.appendChild(c);
    nav.classList.add('hidden');
  }

  // ---------- live progress ring: always visible, bottom right, on every screen ----------
  var ringOpen = false;
  function liveRing(pulse) {
    var box = document.querySelector('.livering');
    if (!S.data || document.body.classList.contains('auth')) { if (box) box.remove(); return; }
    if (!box) {
      box = el('div', 'livering');
      var b = el('button', 'lr-btn'); b.type = 'button'; b.setAttribute('aria-label', 'Overall progress');
      b.onclick = function () { ringOpen = false; go('#/progress/' + (AN.counts().remaining ? 'remaining' : 'completed')); };
      box.appendChild(b); box.appendChild(el('div', 'lr-pop')); document.body.appendChild(box);
    }
    var c = AN.counts(), p = AN.pace(), btn1 = box.querySelector('.lr-btn'), pop = box.querySelector('.lr-pop');
    btn1.style.setProperty('--v', c.coverage);
    btn1.innerHTML = ''; var inner = el('span', 'lr-in'); add(inner, el('b', '', String(c.remaining)), el('small', '', c.remaining ? 'left' : 'done')); btn1.appendChild(inner);
    btn1.title = c.remaining + ' left · ' + c.practised + ' / ' + c.total + ' completed' + (p.paceFinish && c.remaining ? ' · done by ' + fmt(p.paceFinish) : '') + ' · tap to see the questions';
    pop.innerHTML = '';
    add(pop, el('b', '', c.practised + ' / ' + c.total + ' completed (' + Math.round(c.coverage) + '%)'),
      el('span', '', c.remaining ? c.remaining + ' questions left' : 'All questions covered'),
      c.remaining && p.paceFinish ? el('span', '', 'At your pace: done by ' + fmt(p.paceFinish)) : null,
      c.remaining && p.planFinish ? el('span', '', 'Plan finish: ' + fmt(p.planFinish)) : null,
      c.remaining && p.diff != null ? el('span', 'lr-' + (p.diff >= 0 ? 'ok' : 'late'), p.diff > 0 ? p.diff + ' days ahead of plan' : p.diff < 0 ? (-p.diff) + ' days behind · ' + p.neededPerDay + '/day to catch up' : 'On plan') : null);
    var lk = el('a', 'linkbtn', 'See remaining questions'); lk.href = '#/list/remaining'; lk.onclick = function () { ringOpen = false; }; pop.appendChild(lk);
    box.classList.toggle('open', ringOpen);
    box.classList.toggle('above-nav', !nav.classList.contains('hidden'));
    if (pulse) { box.classList.remove('pulse'); void box.offsetWidth; box.classList.add('pulse'); }
  }
  document.addEventListener('click', function (e) { if (ringOpen && !e.target.closest('.livering')) { ringOpen = false; liveRing(); } });
  (function () {
    var orig = PR.record;
    PR.record = function () {
      var wasLeft = AN.counts().remaining;
      return orig.apply(PR, arguments).then(function (r) { liveRing(AN.counts().remaining !== wasLeft); return r; });
    };
  })();

  // ---------- celebrations (once per event; achievements are stored, so never repeated) ----------
  S.onCelebrate = function (events) {
    var big = events.filter(function (e) { return e.kind !== 'xp'; }), xp = events.filter(function (e) { return e.kind === 'xp'; })[0];
    if (xp) { var f = el('div', 'xpfloat', xp.text); document.body.appendChild(f); setTimeout(function () { f.remove(); }, 1600); }
    if (!big.length) return;
    var old = document.querySelector('.celebrate'); if (old) old.remove();
    var box = el('div', 'celebrate'); box.setAttribute('role', 'status');
    big.slice(0, 4).forEach(function (e) { add(box, el('div', 'cel-row', e.text)); });
    if (big.length > 4) box.appendChild(el('div', 'cel-row muted', '+ ' + (big.length - 4) + ' more'));
    box.onclick = function () { box.remove(); };
    document.body.appendChild(box); setTimeout(function () { box.classList.add('out'); setTimeout(function () { box.remove(); }, 400); }, 4200);
  };

  // ---------- charts ----------
  var tip = null;
  function showTip(e, html) { if (!tip) { tip = el('div', 'tip'); document.body.appendChild(tip); } tip.innerHTML = html; tip.style.display = 'block'; var x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8); tip.style.left = x + 'px'; tip.style.top = (e.clientY - tip.offsetHeight - 10) + 'px'; }
  function hideTip() { if (tip) tip.style.display = 'none'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function legend(items) { var l = el('div', 'chart-legend'); items.forEach(function (x) { var s = el('span'); var i = el('i'); i.style.background = x[1]; add(s, i, document.createTextNode(x[0])); l.appendChild(s); }); return l; }
  /* Stacked columns by topic per day, 2px surface gaps, rounded top, hover tooltip, table view. */
  function activityChart(n) {
    var data = AN.activity(n), wrap = el('div', 'chart'), max = Math.max(4, Math.max.apply(null, data.map(function (d) { return d.total; })));
    wrap.appendChild(legend(P.TOPICS.map(function (t) { return [TM[t].name, TM[t].color]; })));
    var W = 720, Hh = 180, padL = 28, padB = 22, cw = (W - padL) / n, bw = Math.max(4, Math.min(34, cw * 0.62));
    var svg = '<svg viewBox="0 0 ' + W + ' ' + (Hh + padB) + '" class="svgc" role="img" aria-label="Practice attempts per day by topic">';
    var step = Math.ceil(max / 4);
    for (var gy = 0; gy <= max; gy += step) { var y = Hh - gy / max * (Hh - 10); svg += '<line x1="' + padL + '" x2="' + W + '" y1="' + y + '" y2="' + y + '" class="grid"/><text x="' + (padL - 6) + '" y="' + (y + 4) + '" class="ax" text-anchor="end">' + gy + '</text>'; }
    data.forEach(function (d, i) {
      var x = padL + i * cw + (cw - bw) / 2, base = Hh;
      var segs = P.TOPICS.filter(function (t) { return d[t] > 0; });
      segs.forEach(function (t, si) {
        var h = d[t] / max * (Hh - 10), top = si === segs.length - 1;
        var y0 = base - h + (si > 0 ? 0 : 0), hh = Math.max(1, h - (si < segs.length - 1 ? 2 : 0));
        if (top) svg += '<path d="' + roundTop(x, base - h, bw, h, 4) + '" fill="' + TM[t].color + '"/>';
        else svg += '<rect x="' + x + '" y="' + (base - h + 2) + '" width="' + bw + '" height="' + Math.max(0, hh) + '" fill="' + TM[t].color + '"/>';
        base -= h;
      });
      var showLbl = n <= 7 || i % Math.ceil(n / 8) === 0 || i === n - 1;
      if (showLbl) svg += '<text x="' + (padL + i * cw + cw / 2) + '" y="' + (Hh + 16) + '" class="ax" text-anchor="middle">' + esc(n <= 7 ? D.parse(d.date).toLocaleDateString(undefined, { weekday: 'short' }) : d.date.slice(8) + '/' + d.date.slice(5, 7)) + '</text>';
      svg += '<rect class="hit" data-i="' + i + '" x="' + (padL + i * cw) + '" y="0" width="' + cw + '" height="' + Hh + '" fill="transparent"/>';
    });
    svg += '</svg>';
    var holder = el('div'); holder.innerHTML = svg; wrap.appendChild(holder);
    holder.querySelectorAll('.hit').forEach(function (r) {
      r.addEventListener('mousemove', function (e) { var d = data[+r.getAttribute('data-i')]; showTip(e, '<b>' + esc(fmt(d.date)) + '</b><br>' + P.TOPICS.map(function (t) { return '<i style="background:' + TM[t].color + '"></i>' + TM[t].name + ': ' + d[t]; }).join('<br>') + '<br>Total: ' + d.total); });
      r.addEventListener('mouseleave', hideTip);
    });
    var det = el('details', 'tableview'); det.appendChild(el('summary', '', 'Show as table'));
    var tb = el('table'); tb.innerHTML = '<tr><th>Date</th><th>JavaScript</th><th>TypeScript</th><th>Angular</th><th>Total</th></tr>' + data.map(function (d) { return '<tr><td>' + esc(d.date) + '</td><td>' + d.js + '</td><td>' + d.ts + '</td><td>' + d.ng + '</td><td>' + d.total + '</td></tr>'; }).join('');
    det.appendChild(tb); wrap.appendChild(det);
    return wrap;
  }
  function roundTop(x, y, w, h, r) { r = Math.min(r, h, w / 2); return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z'; }
  function weekBars(wk) {
    var w = el('div', 'wbars');
    wk.days.forEach(function (d) {
      var info = d.info, col = el('div', 'wb' + (d.date === D.today() ? ' today' : ''));
      var v = info.target ? Math.min(100, info.done / info.target * 100) : 0;
      var track = el('div', 'wb-track'), fill = el('div', 'wb-fill'); fill.style.height = v + '%'; track.appendChild(fill);
      var lbl = info.type === 'study' ? (info.target ? info.done + '/' + info.target : '—') : info.type === 'review' ? 'Review' : 'Off';
      add(col, track, el('b', '', lbl), el('span', '', D.parse(d.date).toLocaleDateString(undefined, { weekday: 'short' })));
      col.title = fmt(d.date) + ': ' + lbl + (info.persisted ? '' : (d.date > D.today() ? ' (planned)' : ''));
      col.onclick = function () { go('#/planner/' + d.date); };
      w.appendChild(col);
    });
    return w;
  }
  function stackBar(parts) { var b = el('div', 'stackbar'); var tot = parts.reduce(function (a, p) { return a + p[1]; }, 0) || 1; parts.forEach(function (p) { if (!p[1]) return; var s = el('span'); s.style.width = (p[1] / tot * 100) + '%'; s.style.background = p[2]; s.title = p[0] + ': ' + p[1]; b.appendChild(s); }); return b; }

  // ---------- Day Planner ----------
  function nextAvailable() {
    DP.nextAvailable().then(function (s) {
      if (!s) { toast('All questions are covered. Keep up with revisions.'); return; }
      if (s.session_date > D.today()) toast('Starting ' + s.session_title + ' scheduled for ' + fmt(s.session_date) + ' (early)');
      startSession(s);
    });
  }
  function startSession(s) {
    var due = RV.due().length;
    if (RV.previousDayMode() && s.session_type === 'new' && s.session_date === D.today() && due &&
      confirm('You have ' + due + ' question' + (due === 1 ? '' : 's') + ' from previous days to revise.\n\nOK = revise them first (recommended)\nCancel = start ' + s.session_title + ' now')) { revSkip = {}; go('#/revise'); return; }
    DP.start(s).then(function () { var qs = DP.questionsOf(s.id), i = 0; qs.some(function (x, k) { if (x.completion_status === 'pending') { i = k; return true; } return false; }); go('#/session/' + s.id + '/' + i); }); }
  function renderPlanner(date) {
    date = date || D.today();
    var today = D.today(), day = DP.day(date);
    header('Day Planner', fmtLong(date), [
      btn('← Previous', 'btn ghost', function () { go('#/planner/' + D.addDays(date, -1)); }),
      btn('Today', date === today ? 'btn' : 'btn ghost', function () { go('#/planner'); }),
      btn('Next →', 'btn ghost', function () { go('#/planner/' + D.addDays(date, 1)); }),
      btn('Week', 'btn ghost', function () { go('#/week/' + date); }),
      btn('Month', 'btn ghost', function () { go('#/month/' + date.slice(0, 7)); }),
      btn('Next available', 'btn', nextAvailable)
    ]);
    main.appendChild(paceBar());
    if (date === D.today() && RV.previousDayMode()) main.appendChild(yesterdayBar());
    var overdue = RV.categories(date).overdue.length;
    kpis([
      { icon: '', label: 'Daily target', value: day.target, color: '#6c5ce7' },
      { icon: '', label: 'Completed this day', value: day.done, color: '#00b894' },
      { icon: '', label: 'Remaining today', value: Math.max(0, day.target - day.done), color: '#e17055' },
      { icon: '', label: 'Achievement', value: day.pct == null ? '—' : pct(day.pct), color: '#0984e3' }
    ]);
    kpis([
      { icon: '', label: 'Planned minutes', value: day.plannedMinutes || 0, color: '#6c5ce7' },
      { icon: '', label: 'Actual minutes', value: day.actualMinutes, color: '#00b894' },
      { icon: '', label: 'Revisions due', value: day.revisionsDue, color: '#fdcb6e' },
      { icon: '', label: 'Overdue', value: overdue, color: '#d63031' }
    ]);
    if (day.type === 'review' && !day.sessions.length && date > today) main.appendChild(el('div', 'banner', 'Weekly review day: pending questions from the week, revisions and weak questions. No new questions.'));
    if (!day.sessions.length) {
      main.appendChild(empty(date < today ? 'Nothing was planned for this day.' : day.type === 'off' ? 'Rest day. No sessions planned.' : day.type === 'review' ? 'Weekly review sessions are generated on the day.' : 'All questions are covered. Only revisions remain.'));
    }
    // today's sessions all done: offer to keep going
    var openToday = day.sessions.some(function (x) { return x.s.id && x.s.session_type !== 'revision' && x.stats.pending > 0 && (x.stats.status === 'upcoming' || x.stats.status === 'in_progress'); });
    if (date === today && day.sessions.length && !openToday && AN.counts().remaining > 0) {
      var ah = el('div', 'ahead'); add(ah, el('div', '', 'Today\u2019s sessions are done. Have more time?'), btn('Continue with next available sessions \u2192', 'btn', nextAvailable)); main.appendChild(ah);
    }
    // a future day that is still a projection can be started now
    if (date > today && day.sessions.some(function (x) { return x.projected; }) && day.target > 0) {
      var sa = el('div', 'ahead'); add(sa, el('div', '', 'These sessions are planned for ' + fmtLong(date) + '. You can study them now; the scheduled date is kept.'),
        btn('Start ' + D.parse(date).toLocaleDateString(undefined, { weekday: 'long' }) + '\u2019s sessions now', 'btn', function () { DP.materialize(date).then(function () { route(); toast('Sessions created. Start any of them below.'); }); }));
      main.appendChild(sa);
    }
    var grid = el('div', 'sessions');
    // revise yesterday first: the Revision session is shown before the new-question sessions
    var ordered = RV.previousDayMode() ? day.sessions.filter(function (x) { return x.s.session_type === 'revision'; }).concat(day.sessions.filter(function (x) { return x.s.session_type !== 'revision'; })) : day.sessions;
    ordered.forEach(function (x) { grid.appendChild(sessionCard(x, date)); });
    main.appendChild(grid);
    if (date === today || date < today) {
      var miss = DP.missedHistory().slice(0, 10);
      if (miss.length) {
        var mc = card('Missed & rescheduled sessions', miss.length + ' recent'), ml = el('div', 'upn');
        mc.appendChild(el('p', 'muted small', 'A session is marked Missed when its day ends with some of its questions not recorded. Those questions are not lost: they move to the next sessions automatically.'));
        miss.forEach(function (s) {
          var qs = DP.questionsOf(s.id), onDay = qs.filter(function (x) { return x.completion_status === 'completed'; }).length;
          var moved = qs.filter(function (x) { return x.completion_status !== 'completed'; }), later = moved.filter(function (x) { return PR.isDone(x.question_id); }).length;
          var open = moved.length - later, caught = qs.length > 0 && open === 0;
          var detail = qs.length ? onDay + ' of ' + qs.length + ' done that day' + (moved.length ? ' · ' + (later ? later + ' done later' : '') + (later && open ? ' · ' : '') + (open ? open + ' still to do' : '') : '') : 'no questions';
          var r = el('div', 'ms'); add(r, el('span', 'ms-t', fmt(s.session_date) + ' · ' + s.session_title), el('span', 'ms-c', detail), s.rescheduled_to ? el('span', 'ms-c', 'moved to ' + fmt(s.rescheduled_to)) : null,
            caught && s.status === 'missed' ? el('span', 'chip ss-completed', 'Caught up') : sessChip(s.status));
          r.title = moved.length ? 'Not recorded that day: ' + moved.map(function (x) { var qx = Q.get(x.question_id); return qx.topic.toUpperCase() + ' ' + qx.number + (PR.isDone(x.question_id) ? ' (done later)' : ''); }).join(', ') : '';
          ml.appendChild(r);
        });
        mc.appendChild(ml); main.appendChild(mc);
      }
    }
    nav.classList.add('hidden');
  }
  /* Minutes recorded on this session's questions since it started. */
  function sessionMinutes(s) {
    var ids = {}; DP.questionsOf(s.id).forEach(function (q) { ids[q.question_id] = true; });
    var from = s.started_at || '';
    return H.all().filter(function (h) { return ids[h.question_id] && (!from || h.created_at >= from) && (!s.completed_at || h.created_at <= s.completed_at); })
      .reduce(function (a, h) { return a + (+h.duration_minutes || 0); }, 0);
  }
  function sessionCard(x, date) {
    var s = x.s, st = x.stats, color = s.topic_id ? TM[s.topic_id].color : '#6c5ce7';
    var c = el('section', 'scard'); c.style.setProperty('--c', color);
    var top = el('div', 'sc-top');
    add(top, el('span', 'sc-time', hm(s.start_time) + ' – ' + hm(s.end_time)), sessChip(s.status === 'rescheduled' ? 'rescheduled' : st.status));
    add(c, top, el('h4', '', s.session_title), el('small', '', (s.topic_id ? TM[s.topic_id].name : s.session_type === 'review' ? 'Weekly review' : 'Revision') + ' · ' + (s.session_type === 'new' ? 'New questions' : s.session_type === 'review' ? 'Pending questions' : 'Due revisions')));
    var nums = el('div', 'statline'); add(nums, stat('Target', st.total), stat('Done', st.done), stat('Pending', st.pending), stat('Complete', Math.round(st.pct) + '%')); c.appendChild(nums);
    c.appendChild(bar(st.pct, color));
    if (!x.projected) {
      var tm = DP.timing(s), info = el('div', 'sc-dates');
      add(info, el('span', '', 'Scheduled ' + fmt(s.session_date)));
      if (s.completed_on) info.appendChild(el('span', '', 'Completed ' + fmt(s.completed_on)));
      else if (s.started_at) info.appendChild(el('span', '', 'Started ' + fmt(s.started_at) + ' ' + new Date(s.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
      if (tm) info.appendChild(el('span', 'chip t-' + tm, tm === 'early' ? 'Completed early' : tm === 'late' ? 'Completed late' : 'On time'));
      var spent = sessionMinutes(s); if (spent) info.appendChild(el('span', '', spent + ' min spent'));
      c.appendChild(info);
    }
    var ids = x.projected ? x.ids : DP.questionsOf(s.id).map(function (r) { return r.question_id; });
    var det = el('details', 'sc-q'); det.appendChild(el('summary', '', 'View questions (' + ids.length + ')'));
    var ql = el('div', 'upn');
    if (!ids.length) {
      var nxt = RV.categories().upcoming[0];
      ql.appendChild(empty(s.session_type === 'new' ? 'No questions assigned.' : x.projected ? 'Revisions are assigned on the day from the revision schedule.' : 'Nothing due right now.' + (nxt ? ' Next revision: ' + fmt(nxt.revision_date) + ' (' + RV.categories().upcoming.length + ' upcoming).' : ' Practise a question and rate it; its revision is scheduled automatically.')));
    }
    if (!x.projected && s.session_type === 'revision' && date === D.today()) {
      var nowDue = RV.due().length;
      c.appendChild(el('div', 'muted small', nowDue ? nowDue + ' revision' + (nowDue === 1 ? '' : 's') + ' due now (this session updates automatically).' : (st.total ? '' : 'No revisions due yet. ') + 'Revisions you practise today are scheduled for the coming days.'));
      if (nowDue) { var rb = el('div', 'sc-acts'); rb.appendChild(btn('Start daily revision', 'btn', function () { revSkip = {}; go('#/revise'); })); c.appendChild(rb); }
    }
    var rows = x.projected ? [] : DP.questionsOf(s.id);
    ids.forEach(function (id, k) { var r = rows[k], extra = r ? (r.completion_status === 'completed' ? '✓ done' : r.completion_status === 'carried_forward' ? 'carried forward' : 'pending') : 'planned'; ql.appendChild(qRow(id, extra, x.projected ? null : function () { go('#/session/' + s.id + '/' + k); })); });
    det.appendChild(ql); c.appendChild(det);
    if (!x.projected && s.status !== 'rescheduled') {
      var a = el('div', 'sc-acts'), today = D.today();
      if (date >= today && st.total) {
        if (st.status === 'upcoming') a.appendChild(btn('Start session', 'btn', function () { startSession(s); }));
        else if (st.status === 'in_progress') a.appendChild(btn('Continue session', 'btn', function () { startSession(s); }));
        if (st.status !== 'completed') a.appendChild(btn('Mark session complete', 'btn ghost', function () {
          if (st.pending && !confirm(st.pending + ' question(s) are not done. Your completed questions are kept and the unfinished ones move to the next session. Mark the session complete?')) return;
          DP.complete(s).then(function () { toast('Session marked complete'); route(); });
        }));
      }
      if (date <= today && st.pending > 0 && s.status !== 'completed' || (date < today && st.pending > 0)) a.appendChild(btn('Reschedule', 'btn ghost', function () {
        askDate('Reschedule this session', D.addDays(today, 1), 'Notify me when the session starts').then(function (d) { if (!d) return; if (d < today) return toast('Pick today or a future date', true); DP.reschedule(s, d).then(function () { toast('Rescheduled to ' + fmt(d)); route(); }); });
      }));
      if (a.children.length) c.appendChild(a);
    }
    if (x.projected) c.appendChild(el('div', 'muted small', 'Planned automatically from your current progress. It updates if you miss or finish questions early.'));
    return c;
  }
  function renderWeek(date) {
    var start = D.weekStart(date || D.today()), wk = AN.week(start);
    header('Weekly planner', 'Week of ' + fmtLong(start), [
      btn('← Previous week', 'btn ghost', function () { go('#/week/' + D.addDays(start, -7)); }),
      btn('This week', 'btn ghost', function () { go('#/week/' + D.today()); }),
      btn('Next week →', 'btn ghost', function () { go('#/week/' + D.addDays(start, 7)); }),
      btn('Month', 'btn ghost', function () { go('#/month/' + start.slice(0, 7)); })
    ]);
    kpis([
      { icon: '', label: 'Planned new questions', value: wk.planned, color: '#6c5ce7' },
      { icon: '', label: 'Completed', value: wk.completed, color: '#00b894' },
      { icon: '', label: 'Consistency', value: wk.consistency == null ? '—' : Math.round(wk.consistency) + '%', color: '#0984e3' },
      { icon: '', label: 'Missed sessions', value: wk.missed, color: '#d63031' }
    ]);
    var g = el('div', 'weekgrid');
    wk.days.forEach(function (d) {
      var info = d.info, c = el('button', 'wday' + (d.date === D.today() ? ' today' : '') + ' t-' + info.type); c.type = 'button';
      add(c, el('b', '', D.parse(d.date).toLocaleDateString(undefined, { weekday: 'long' })), el('span', 'muted', fmt(d.date)));
      if (info.type === 'off') c.appendChild(el('div', 'wd-m', 'Rest day'));
      else if (info.type === 'review') c.appendChild(el('div', 'wd-m', 'Weekly review · no new questions'));
      if (info.target) { add(c, el('div', 'wd-big', info.done + ' / ' + info.target), bar(info.pct || 0)); }
      info.sessions.forEach(function (x) { if (x.s.status === 'rescheduled') return; var r = el('div', 'wd-s'); r.style.setProperty('--c', x.s.topic_id ? TM[x.s.topic_id].color : '#6c5ce7'); add(r, el('i'), el('span', '', x.s.session_title + ' · ' + x.stats.total)); c.appendChild(r); });
      if (info.revisionsDue && d.date >= D.today()) c.appendChild(el('div', 'wd-m', info.revisionsDue + ' revisions due'));
      c.onclick = function () { go('#/planner/' + d.date); };
      g.appendChild(c);
    });
    main.appendChild(g);
    var fin = DP.finishDate(), c2 = AN.counts();
    main.appendChild(el('div', 'banner soft', c2.remaining === 0 ? 'All 275 questions are covered. Keep revising.' : 'At the current plan, all ' + c2.total + ' questions will be covered by ' + (fin ? fmtLong(fin) : '—') + ' (' + c2.remaining + ' remaining).'));
    nav.classList.add('hidden');
  }
  function renderMonth(ym) {
    ym = ym || D.today().slice(0, 7);
    var first = ym + '-01', d0 = D.parse(first), prev = D.toStr(new Date(d0.getFullYear(), d0.getMonth() - 1, 1)).slice(0, 7), next = D.toStr(new Date(d0.getFullYear(), d0.getMonth() + 1, 1)).slice(0, 7);
    header('Monthly calendar', d0.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), [
      btn('←', 'btn ghost', function () { go('#/month/' + prev); }), btn('This month', 'btn ghost', function () { go('#/month'); }), btn('→', 'btn ghost', function () { go('#/month/' + next); }), btn('Week', 'btn ghost', function () { go('#/week/' + first); })
    ]);
    var cal = el('div', 'cal');
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach(function (w) { cal.appendChild(el('div', 'cal-h', w)); });
    var start = D.weekStart(first), today = D.today();
    for (var i = 0; i < 42; i++) {
      var d = D.addDays(start, i); if (i >= 35 && d.slice(0, 7) !== ym) break;
      var info = DP.day(d), c = el('button', 'cal-d' + (d.slice(0, 7) !== ym ? ' out' : '') + (d === today ? ' today' : '') + ' t-' + info.type); c.type = 'button';
      c.appendChild(el('b', '', String(+d.slice(8))));
      if (info.type === 'review') c.appendChild(el('span', 'cal-m', 'Review'));
      else if (info.type === 'off') c.appendChild(el('span', 'cal-m', 'Rest'));
      if (info.target) { c.appendChild(el('span', 'cal-n', (d <= today ? info.done + '/' : '') + info.target + ' new')); c.appendChild(bar(d <= today ? (info.pct || 0) : 0)); }
      if (info.sessions.some(function (x) { return x.stats.status === 'missed'; })) c.appendChild(el('span', 'chip ss-missed', 'Missed'));
      (function (dd) { c.onclick = function () { go('#/planner/' + dd); }; })(d);
      cal.appendChild(c);
    }
    main.appendChild(cal);
    nav.classList.add('hidden');
  }

  // ---------- Question details ----------
  function renderQuestion(id, ctx) {
    var qq = Q.get(id); if (!qq) return renderDashboard();
    var p = PR.get(id), color = TM[qq.topic].color;
    openedAt = Date.now();
    try { localStorage.setItem('prep-last', id); } catch (e) { /* ignore */ }
    var back = btn(ctx ? '← Back to Day Planner' : '← Back', 'back', function () { if (ctx) go('#/planner/' + ctx.s.session_date); else history.length > 1 ? history.back() : go('#/'); });
    main.appendChild(back);
    if (ctx) main.appendChild(el('div', 'crumb', ctx.s.session_title + ' session · question ' + (ctx.i + 1) + ' of ' + ctx.rows.length));
    else main.appendChild(el('div', 'crumb', TM[qq.topic].name + ' · Question ' + qq.number + ' of ' + Q.byTopic(qq.topic).length));
    var pill = el('span', 'pill', TM[qq.topic].name); pill.style.setProperty('--c', color);
    var diff = el('span', 'chip diff-' + qq.difficulty.toLowerCase(), qq.difficulty);
    var pr = el('div', 'pillrow'); add(pr, pill, diff, statusChip(p.status)); main.appendChild(pr);
    main.appendChild(el('h2', 'qtitle', 'Q' + qq.number + '. ' + qq.title));

    // progress bar: compact by default (priority: status + the two main actions), details on demand
    var done = PR.isDone(id), pendingRev = RV.pendingFor(id), revDue = pendingRev && pendingRev.revision_date <= D.today();
    function after(ok) { if (ok !== false) route(); }
    var open = false; try { open = localStorage.getItem('prep-tracker-open') === '1'; } catch (e) { open = false; }
    var tc = el('section', 'tbar' + (open ? ' open' : '')); tc.style.setProperty('--c', color);
    var bar1 = el('div', 'tb-row');
    var sum = el('div', 'tb-sum');
    sum.appendChild(statusChip(p.status));
    var cf = el('span', 'tb-conf'); for (var k = 1; k <= 5; k++) cf.appendChild(el('i', k <= (p.confidence_level || 0) ? 'on' : ''));
    cf.appendChild(el('em', '', p.confidence_level ? PR.confLabel(p.confidence_level) : 'Not rated')); sum.appendChild(cf);
    if (p.next_revision_at && done) sum.appendChild(el('span', 'tb-rev' + (revDue ? ' due' : ''), (revDue ? 'Revision due ' : 'Next revision ') + fmt(p.next_revision_at)));
    bar1.appendChild(sum);
    var primary = el('div', 'tb-acts');
    if (revDue) primary.appendChild(btn('↻ Complete revision', 'btn', function () { practise(id, { type: 'revision' }).then(after); }));
    else primary.appendChild(btn(done ? '✓ Record practice' : '✓ Mark as Practised', 'btn', function () { practise(id).then(after); }));
    if (p.status !== 'CONFIDENT') primary.appendChild(btn('Confident', 'btn ghost', function () { PR.markConfident(id, { duration: minutesOpen() }).then(function () { toast('Marked as Confident'); after(); }); }));
    var tog = btn(open ? 'Hide details ▴' : 'Details ▾', 'tb-toggle', function () {
      open = !open; tc.classList.toggle('open', open); tog.textContent = open ? 'Hide details ▴' : 'Details ▾'; tog.setAttribute('aria-expanded', open);
      try { localStorage.setItem('prep-tracker-open', open ? '1' : '0'); } catch (e) { /* ignore */ }
    });
    tog.setAttribute('aria-expanded', open); primary.appendChild(tog);
    bar1.appendChild(primary); tc.appendChild(bar1);

    var det = el('div', 'tb-details');
    var grid = el('div', 'tgrid');
    [['Attempts', p.attempt_count || 0], ['Revisions', p.total_revision_count || 0], ['First practised', fmt(p.first_practised_at)], ['Last practised', fmt(p.last_practised_at)]].forEach(function (x) { var d = el('div'); add(d, el('span', '', x[0]), el('b', '', String(x[1]))); grid.appendChild(d); });
    det.appendChild(grid);
    var acts = el('div', 'tacts');
    acts.appendChild(btn('Mark as Learning', 'tick' + (p.status === 'LEARNING' ? ' on' : ''), function () { PR.setLearning(id).then(function () { toast('Marked as Learning'); after(); }); }));
    if (revDue) acts.appendChild(btn('Record practice', 'tick', function () { practise(id).then(after); }));
    if (p.attempt_count > 0) acts.appendChild(btn('Change confidence', 'tick', function () { askConfidence('Change confidence', p.confidence_level).then(function (c) { if (c) PR.changeConfidence(id, c).then(function () { toast('Confidence updated'); after(); }); }); }));
    acts.appendChild(btn('Schedule revision', 'tick', function () { askDate('Schedule revision for', p.next_revision_at || D.addDays(D.today(), 1), 'Notify me when it is due').then(function (d) { if (d) RV.schedule(id, d).then(function () { toast('Revision on ' + fmt(d)); after(); }); }); }));
    det.appendChild(acts);
    var hist = H.forQuestion(id);
    det.appendChild(el('div', 'tb-h', 'Practice history (' + hist.length + ')'));
    if (!hist.length) det.appendChild(el('p', 'muted small', 'No attempts recorded yet. Opening a question does not count as practice.'));
    else {
      var hl = el('div', 'hlist');
      hist.slice().reverse().slice(0, 10).forEach(function (h) {
        var r = el('div', 'hrow'); add(r, el('b', '', '#' + h.attempt_number), el('span', '', fmt(h.practice_date)), el('span', 'chip ' + (h.practice_type === 'revision' ? 'ss-in_progress' : h.practice_type === 'challenge' ? 'ss-missed' : 'ss-upcoming'), h.practice_type === 'revision' ? 'Revision' : h.practice_type === 'challenge' ? 'Challenge' : 'New'), el('span', '', 'Confidence ' + h.confidence_rating), el('span', 'muted', h.duration_minutes + ' min'));
        hl.appendChild(r);
      });
      det.appendChild(hl);
    }
    tc.appendChild(det);
    main.appendChild(tc);

    // original study material (read-only)
    var mat = el('details', 'material'); mat.open = true; mat.appendChild(el('summary', '', 'Study material'));
    var sa = main; main = mat;
    function block(title, fill, extra) { var bl = el('section', 'block' + (extra ? ' ' + extra : '')); bl.style.setProperty('--c', color); var h = el('h4'); add(h, el('i'), document.createTextNode(title)); bl.appendChild(h); fill(bl); main.appendChild(bl); }
    var pair = el('div', 'pair'); main.appendChild(pair); var m2 = main; main = pair;
    block('Simple answer', function (b) { b.appendChild(el('p', '', qq.short)); }, 'answer');
    block('Key points', function (b) { var u = el('ul'); qq.points.forEach(function (t) { u.appendChild(el('li', '', t)); }); b.appendChild(u); });
    main = m2;
    block('What to say', function (b) { add(b, el('div', 'say', qq.say), el('p', 'say-hint', 'Replace [project] with your project name. Say it in your own words.')); });
    if (window.INSHORT && window.INSHORT[qq.id]) block('In short', function (b) { b.appendChild(inShort(qq)); }, 'inshort');
    block('Be ready to explain', function (b) { var u = el('ul', 'expl'); qq.explain.forEach(function (t) { var li = el('li', ''); if (Array.isArray(t)) { var w = el('div', 'qa'); add(w, el('div', 'fq', t[0]), el('div', 'fa', t[1])); li.appendChild(w); } else li.textContent = t; u.appendChild(li); }); b.appendChild(u); });
    if (qq.trade) block('Trade-off (pros and cons)', function (b) { b.appendChild(el('p', '', qq.trade)); }, 'trade');
    if (qq.code) {
      var wrap = el('section', 'codewrap'), head = el('div', 'codehead'); head.appendChild(el('span', '', 'Short code example'));
      head.appendChild(btn('Copy code', 'copy', function () { if (navigator.clipboard) navigator.clipboard.writeText(qq.code).then(function () { toast('Code copied'); }, function () { toast('Copy not allowed here', true); }); }));
      var pre = el('pre'); pre.appendChild(el('code', '', qq.code)); add(wrap, head, pre); main.appendChild(wrap);
    }
    main = sa; main.appendChild(mat);

    // bottom navigation: within the session, otherwise across all questions
    var all = Q.all();
    if (ctx) {
      var i = ctx.i, n = ctx.rows.length;
      $('prev').disabled = i === 0; $('next').disabled = i === n - 1; $('mid').textContent = (i + 1) + ' / ' + n;
      $('prev').onclick = function () { go('#/session/' + ctx.s.id + '/' + (i - 1)); };
      $('next').onclick = function () { go('#/session/' + ctx.s.id + '/' + (i + 1)); };
    } else {
      var k = qq.order;
      $('prev').disabled = k === 0; $('next').disabled = k === all.length - 1; $('mid').textContent = (k + 1) + ' / ' + all.length;
      $('prev').onclick = function () { go('#/q/' + all[k - 1].id); };
      $('next').onclick = function () { go('#/q/' + all[k + 1].id); };
    }
    nav.classList.remove('hidden');
    window.scrollTo(0, 0);
  }
  function inShort(qq) {
    var ins = window.INSHORT && window.INSHORT[qq.id], w = el('div'); if (!ins) return w;
    var g = el('div', 'ins-grid');
    [['What', 'ins-what'], ['Why', 'ins-why'], ['Pros', 'ins-pros'], ['Cons', 'ins-cons']].forEach(function (x, i) {
      var c = el('div', 'ins-card ' + x[1]); add(c, el('div', 'ins-label', x[0]), el('div', 'ins-text', ins[i])); g.appendChild(c);
    });
    w.appendChild(g);
    if (ins[4]) { var r = el('div', 'ins-remember'); add(r, el('span', 'ins-label', 'Remember'), el('span', 'ins-text', ins[4])); w.appendChild(r); }
    return w;
  }
  function renderSession(sid, i) {
    var s = DP.session(sid); if (!s) return go('#/planner');
    var rows = DP.questionsOf(sid); if (!rows.length) return go('#/planner/' + s.session_date);
    i = Math.max(0, Math.min(rows.length - 1, +i || 0));
    renderQuestion(rows[i].question_id, { s: s, rows: rows, i: i });
  }

  // ---------- Question lists ----------
  var LIST_TITLE = { all: 'All questions', practised: 'Completed questions', confident: 'Confident questions', remaining: 'Remaining questions', js: 'JavaScript', ts: 'TypeScript', ng: 'Angular' };
  var listTerm = '', listStatus = 'any', listDiff = 'any', listFor = '';
  var LIST_SUB = { all: 'Every question across the three topics.', practised: 'Every question you have covered, newest first, grouped by the day you completed it.', confident: 'Questions you can explain independently.', remaining: 'Questions still to cover, with the day each one is planned for.' };
  var LIST_EMPTY = {
    practised: ['', 'Nothing practised yet', 'Start today’s first session. Each question you record shows up here.'],
    confident: ['', 'No confident questions yet', 'After practising, mark a question Confident when you can explain it on your own.'],
    remaining: ['', 'All questions covered', 'Every question is practised. Keep up with your revisions.']
  };
  /* First completion of a question: date and where it came from (plan or random challenge). */
  function completedInfo(qid) {
    var h = H.forQuestion(qid).filter(function (x) { return x.practice_type === 'new'; })[0];
    var via = S.data.activity && S.data.activity.some(function (x) { return x.question_id === qid && x.activity_type === 'challenge' && x.new_coverage; }) ? 'challenge' : 'plan';
    var p = PR.get(qid), date = h ? h.practice_date : (p.first_practised_at ? D.toStr(new Date(p.first_practised_at)) : null);
    return { date: date, via: via };
  }
  /* When each remaining question is planned: today's sessions, today's challenge, then the projection. */
  function plannedMap() {
    var m = {}, today = D.today();
    S.data.sessionQs.forEach(function (r) { var s = DP.session(r.session_id); if (s && s.session_type === 'new' && r.completion_status === 'pending' && s.session_date >= today && !m[r.question_id]) m[r.question_id] = s.session_date; });
    if (LS.available()) LS.challengeIds(today).forEach(function (id) { if (!m[id] && !PR.isDone(id)) m[id] = 'challenge'; });
    DP.projection().days.forEach(function (d) { if (d.alloc) P.TOPICS.forEach(function (t) { (d.alloc[t] || []).forEach(function (id) { if (!m[id]) m[id] = d.date; }); }); });
    return m;
  }
  /* Progress screen (opened from the circle): Completed and Remaining questions as two tabs. */
  function renderProgress(tab) {
    tab = tab === 'completed' ? 'completed' : 'remaining';
    var c = AN.counts(), t = el('div', 'ptabs');
    [['completed', 'Completed', c.practised, '#00b894'], ['remaining', 'Remaining', c.remaining, '#e17055']].forEach(function (x) {
      var b = el('a', 'ptab' + (tab === x[0] ? ' on' : '')); b.href = '#/progress/' + x[0]; b.style.setProperty('--c', x[3]);
      add(b, el('b', '', String(x[2])), el('span', '', x[1] + ' questions')); t.appendChild(b);
    });
    main.appendChild(t);
    renderQList(tab === 'completed' ? 'practised' : 'remaining');
  }
  function renderQList(kind) {
    var items = AN.list(kind), last = 'list:' + kind;
    if (listFor !== last) { listStatus = 'any'; listDiff = 'any'; listTerm = ''; listFor = last; }
    var head = el('div', 'lh');
    var ht = el('div'); add(ht, el('small', 'kicker', 'Question tracker'), el('h1', '', LIST_TITLE[kind] || 'Questions'));
    if (LIST_SUB[kind] || TM[kind]) ht.appendChild(el('p', 'muted', LIST_SUB[kind] || items.length + ' questions in ' + TM[kind].name + '.'));
    head.appendChild(ht);
    var srch = el('label', 'searchbox'); add(srch, el('span', 'si', '⌕'));
    var inp = el('input'); inp.type = 'search'; inp.placeholder = 'Search questions'; inp.value = listTerm; inp.setAttribute('aria-label', 'Search in this list');
    srch.appendChild(inp); head.appendChild(srch); main.appendChild(head);
    var planned = kind === 'remaining' ? plannedMap() : null;
    if (kind === 'practised' || kind === 'remaining') {
      var cnt = AN.counts(), pc = AN.pace(), sum = el('div', 'listsum');
      if (kind === 'practised') add(sum, el('b', '', cnt.practised + ' of ' + cnt.total + ' completed'), el('span', '', Math.round(cnt.coverage) + '% covered · ' + cnt.confident + ' confident' + (LS.available() && LS.challengeCovered() ? ' · ' + LS.challengeCovered() + ' via random challenge' : '')));
      else add(sum, el('b', '', cnt.remaining + ' remaining'), el('span', '', pc.done ? 'All covered' : (pc.paceFinish ? 'At your pace: done by ' + fmtLong(pc.paceFinish) : 'Plan finish: ' + (pc.planFinish ? fmtLong(pc.planFinish) : '—'))));
      sum.appendChild(bar(cnt.coverage, '#00b894'));
      main.appendChild(sum);
    }

    // status pills with live counts (replaces the dropdown)
    var counts = { any: items.length, NOT_STARTED: 0, LEARNING: 0, PRACTISED: 0, CONFIDENT: 0 };
    items.forEach(function (qq) { counts[PR.status(qq.id)]++; });
    var pills = el('div', 'pills'), pillBtns = {};
    ['any', 'NOT_STARTED', 'LEARNING', 'PRACTISED', 'CONFIDENT'].forEach(function (s) {
      if (s !== 'any' && !counts[s] && kind !== 'all' && !TM[kind]) return;
      var b = btn('', 'pillf' + (listStatus === s ? ' on' : ''), function () { listStatus = s; Object.keys(pillBtns).forEach(function (k) { pillBtns[k].classList.toggle('on', k === s); }); draw(); });
      if (s !== 'any') b.appendChild(el('i', 'sdot s-' + s.toLowerCase()));
      add(b, el('span', '', s === 'any' ? 'All' : PR.label(s)), el('em', '', String(counts[s])));
      pillBtns[s] = b; pills.appendChild(b);
    });
    // difficulty filter
    var dcount = { any: items.length, Easy: 0, Medium: 0, Hard: 0 }, diffBtns = {};
    items.forEach(function (qq) { dcount[qq.difficulty]++; });
    var dpills = el('div', 'pills diff');
    dpills.appendChild(el('span', 'pl', 'Difficulty'));
    ['any', 'Easy', 'Medium', 'Hard'].forEach(function (d) {
      var b = btn('', 'pillf' + (listDiff === d ? ' on' : '') + (d !== 'any' ? ' d-' + d.toLowerCase() : ''), function () { listDiff = d; Object.keys(diffBtns).forEach(function (k) { diffBtns[k].classList.toggle('on', k === d); }); draw(); });
      add(b, el('span', '', d === 'any' ? 'All levels' : d), el('em', '', String(dcount[d])));
      diffBtns[d] = b; dpills.appendChild(b);
    });
    var filt = el('div', 'filterbar'); add(filt, pills, dpills);
    main.appendChild(filt);
    var box = el('div', 'qlist'); main.appendChild(box);

    function row(qq) {
      var p = PR.get(qq.id), r = el('button', 'qrow'); r.type = 'button'; r.style.setProperty('--c', TM[qq.topic].color);
      var num = el('span', 'qnum', 'Q' + qq.number);
      var mid = el('span', 'qmid'); add(mid, el('span', 'qt', qq.title));
      var meta = el('span', 'qmeta'); add(meta, statusChip(p.status), el('span', 'chip diff-' + qq.difficulty.toLowerCase(), qq.difficulty));
      if (kind === 'practised') { var ci = completedInfo(qq.id); meta.appendChild(el('span', 'qm', 'Completed ' + fmt(ci.date) + (ci.via === 'challenge' ? ' · via challenge' : ''))); }
      if (planned) { var pd = planned[qq.id]; meta.appendChild(el('span', 'qm' + (pd === D.today() || pd === 'challenge' ? ' due' : ''), pd === 'challenge' ? 'In today’s challenge' : pd ? (pd === D.today() ? 'Planned today' : 'Planned ' + fmt(pd)) : 'Not planned yet')); }
      if (p.attempt_count) meta.appendChild(el('span', 'qm', p.attempt_count + (p.attempt_count === 1 ? ' attempt' : ' attempts')));
      if (p.next_revision_at && PR.isDone(qq.id)) meta.appendChild(el('span', 'qm' + (p.next_revision_at <= D.today() ? ' due' : ''), (p.next_revision_at < D.today() ? 'Overdue · ' : 'Revise ') + fmt(p.next_revision_at)));
      mid.appendChild(meta);
      var conf = el('span', 'qconf'); conf.setAttribute('aria-label', 'Confidence ' + (p.confidence_level || 'not rated'));
      for (var k = 1; k <= 5; k++) conf.appendChild(el('i', k <= (p.confidence_level || 0) ? 'on' : ''));
      add(r, num, mid, conf, el('span', 'go', '›'));
      r.onclick = function () { go('#/q/' + qq.id); };
      return r;
    }
    function draw() {
      box.innerHTML = ''; var t = listTerm.toLowerCase().trim(), st = listStatus;
      var f = items.filter(function (qq) { return (!t || (qq.title + ' q' + qq.number).toLowerCase().indexOf(t) > -1) && (st === 'any' || PR.status(qq.id) === st) && (listDiff === 'any' || qq.difficulty === listDiff); });
      if (!f.length) {
        var e = LIST_EMPTY[kind], es = el('div', 'estate');
        if (!items.length && e) {
          add(es, el('div', 'ei', e[0]), el('h3', '', e[1]), el('p', 'muted', e[2]));
          if (kind !== 'remaining') es.appendChild(btn('Open Day Planner', 'btn', function () { go('#/planner'); }));
        } else { add(es, el('div', 'ei', ''), el('h3', '', 'No matching questions'), el('p', 'muted', 'Try another word or choose a different status.')); es.appendChild(btn('Clear filters', 'btn ghost', function () { listTerm = ''; inp.value = ''; pillBtns.any.click(); diffBtns.any.click(); })); }
        box.appendChild(es); return;
      }
      if (kind === 'practised') {
        var byDay = {}; f.forEach(function (qq) { var d = completedInfo(qq.id).date || 'unknown'; (byDay[d] = byDay[d] || []).push(qq); });
        Object.keys(byDay).sort().reverse().forEach(function (d) {
          var g2 = byDay[d], sec2 = el('section', 'qgroup'); sec2.style.setProperty('--c', '#00b894');
          var gh2 = el('div', 'qgh'); add(gh2, el('i'), el('b', '', d === 'unknown' ? 'Earlier' : fmtLong(d)), el('span', '', g2.length + (g2.length === 1 ? ' question' : ' questions')));
          sec2.appendChild(gh2); g2.forEach(function (qq) { sec2.appendChild(row(qq)); }); box.appendChild(sec2);
        });
        return;
      }
      if (planned) f = f.slice().sort(function (x, y) { var a1 = planned[x.id] === 'challenge' ? '0' : planned[x.id] || '9', b1 = planned[y.id] === 'challenge' ? '0' : planned[y.id] || '9'; return a1 < b1 ? -1 : a1 > b1 ? 1 : x.order - y.order; });
      P.TOPICS.forEach(function (tp) {
        var g = f.filter(function (qq) { return qq.topic === tp; }); if (!g.length) return;
        var sec = el('section', 'qgroup'); sec.style.setProperty('--c', TM[tp].color);
        var gh = el('div', 'qgh'); add(gh, el('i'), el('b', '', TM[tp].name), el('span', '', g.length + (g.length === 1 ? ' question' : ' questions')));
        sec.appendChild(gh); g.forEach(function (qq) { sec.appendChild(row(qq)); }); box.appendChild(sec);
      });
    }
    inp.oninput = function () { listTerm = inp.value; draw(); };
    draw(); nav.classList.add('hidden');
  }

  // ---------- Revision tracker ----------
  var revTab = 'dueToday';
  function renderRevisions() {
    var c = RV.categories(), comp = RV.compliance(), due = RV.due();
    header('Progress management', 'Revision tracker', due.length ? [btn('Start daily revision (' + due.length + ')', 'btn', function () { revSkip = {}; go('#/revise'); })] : null);
    kpis([
      { icon: '', label: 'Due today', value: c.dueToday.length, color: '#0984e3', onclick: function () { revTab = 'dueToday'; route(); } },
      { icon: '', label: 'Overdue', value: c.overdue.length, color: '#d63031', onclick: function () { revTab = 'overdue'; route(); } },
      { icon: '', label: 'Upcoming', value: c.upcoming.length, color: '#6c5ce7', onclick: function () { revTab = 'upcoming'; route(); } },
      { icon: '', label: comp.pct == null ? 'Completed' : 'Completed · ' + Math.round(comp.pct) + '% on time', value: c.completed.length, color: '#00b894', onclick: function () { revTab = 'completed'; route(); } }
    ]);
    if (LS.available()) {
      var t = LS.revisionToday(), rs = LS.revisionStreak(), tr = LS.topicRevision(), pc = card('Today’s revision progress', t.completed + ' of ' + t.total + ' done');
      var sl = el('div', 'statline'); add(sl, stat('Due today (incl. overdue)', t.total), stat('Completed today', t.completed), stat('Pending', t.pending), stat('Missed (7+ days late)', t.missed), stat('Completion', t.pct == null ? '—' : Math.round(t.pct) + '%'), stat('Revision streak', rs.current + ' d'));
      add(pc, sl, bar(t.pct || 0, SER.revision));
      var tt = el('div', 'tperf'); P.TOPICS.forEach(function (tp) { var x = tr[tp], r = el('div', 'tp-r'); r.style.setProperty('--c', TM[tp].color); add(r, el('i'), el('span', '', TM[tp].name), el('em', '', x.count ? x.count + ' revisions · avg confidence ' + x.avg.toFixed(1) : 'no revisions yet')); tt.appendChild(r); });
      pc.appendChild(tt); main.appendChild(pc);
    }
    if (RV.previousDayMode()) { main.appendChild(yesterdayBar()); main.appendChild(dayTrackerCard()); }
    var names = { dueToday: 'Due today', overdue: 'Overdue', missed: 'Missed', upcoming: 'Upcoming', completed: 'Completed' };
    var tabs = el('div', 'tktabs big'); Object.keys(names).forEach(function (k) { tabs.appendChild(btn(names[k] + ' (' + c[k].length + ')', 'tkt' + (revTab === k ? ' on' : ''), function () { revTab = k; route(); })); });
    main.appendChild(tabs);
    var box = el('div', 'card'), l = el('div', 'upn'), rows = c[revTab];
    if (!rows.length) l.appendChild(empty(revTab === 'completed' ? 'No revisions completed yet.' : revTab === 'missed' ? 'No missed revisions. A revision counts as missed when it is still pending 7+ days after its date.' : 'Nothing ' + names[revTab].toLowerCase() + '.'));
    rows.slice(0, 300).forEach(function (r) {
      var p = PR.get(r.question_id), wrap = el('div', 'revrow');
      wrap.appendChild(qRow(r.question_id, (revTab === 'completed' ? 'done ' + fmt(r.completed_at) : fmt(r.revision_date)) + ' · conf ' + (p.confidence_level || '—')));
      if (revTab !== 'completed') {
        var a = el('div', 'sc-acts');
        if (revTab !== 'upcoming') a.appendChild(btn('Complete', 'btn', function () { practise(r.question_id, { type: 'revision' }).then(function (ok) { if (ok) route(); }); }));
        a.appendChild(btn('Reschedule', 'btn ghost', function () { askDate('Reschedule revision', r.revision_date < D.today() ? D.today() : r.revision_date).then(function (d) { if (d) RV.schedule(r.question_id, d).then(route); }); }));
        wrap.appendChild(a);
      }
      l.appendChild(wrap);
    });
    box.appendChild(l); main.appendChild(box);
    main.appendChild(el('p', 'muted small', RV.previousDayMode() ? 'Rule: everything you cover is revised once, the next day. “Needs more practice” brings it back the day after. Unfinished revisions carry forward until you do them; they only complete when you record them.' : 'Intervals by confidence: ' + [1, 2, 3, 4, 5].map(function (k) { return k + ' → ' + S.Settings.get().revision_settings.intervals[k] + 'd'; }).join(' · ') + '. Revisions only complete when you record them.'));
    nav.classList.add('hidden');
  }

  // ---------- Practice history ----------
  var hTopic = 'all', hType = 'all';
  function renderHistory() {
    header('Progress management', 'Practice history');
    var all = H.all();
    var today = D.today(), wk = D.weekStart(today);
    kpis([
      { icon: '', label: 'Total attempts', value: all.length, color: '#6c5ce7' },
      { icon: '', label: 'Today', value: H.onDate(today).length, color: '#0984e3' },
      { icon: '', label: 'This week', value: all.filter(function (h) { return h.practice_date >= wk; }).length, color: '#00b894' },
      { icon: '', label: 'Revision attempts', value: all.filter(function (h) { return h.practice_type === 'revision'; }).length, color: '#fdcb6e' }
    ]);
    var ac = card('Daily activity', 'Last 30 days'); ac.appendChild(activityChart(30)); main.appendChild(ac);
    var f = el('div', 'filters'), s1 = el('select', 'search'), s2 = el('select', 'search');
    [['all', 'All topics']].concat(P.TOPICS.map(function (t) { return [t, TM[t].name]; })).forEach(function (o) { var e = el('option', '', o[1]); e.value = o[0]; e.selected = hTopic === o[0]; s1.appendChild(e); });
    [['all', 'All attempts'], ['new', 'New only'], ['revision', 'Revision only'], ['challenge', 'Challenge only']].forEach(function (o) { var e = el('option', '', o[1]); e.value = o[0]; e.selected = hType === o[0]; s2.appendChild(e); });
    s1.onchange = function () { hTopic = s1.value; route(); }; s2.onchange = function () { hType = s2.value; route(); };
    add(f, s1, s2); main.appendChild(f);
    var rows = all.filter(function (h) { var qq = Q.get(h.question_id); return qq && (hTopic === 'all' || qq.topic === hTopic) && (hType === 'all' || h.practice_type === hType); }).slice().reverse();
    var box = card('Attempts', rows.length + ' records');
    if (!rows.length) box.appendChild(empty('No practice recorded yet.'));
    else {
      var t = el('table', 'htable'); t.innerHTML = '<tr><th>Date</th><th>Question</th><th>#</th><th>Type</th><th>Conf</th><th>Min</th></tr>';
      rows.slice(0, 500).forEach(function (h) { var qq = Q.get(h.question_id), tr = el('tr'); tr.innerHTML = '<td>' + esc(h.practice_date) + '</td><td><a href="#/q/' + esc(qq.id) + '">' + esc(qq.topic.toUpperCase() + ' ' + qq.number + ' · ' + qq.title) + '</a></td><td>' + h.attempt_number + '</td><td>' + esc(h.practice_type) + '</td><td>' + h.confidence_rating + '</td><td>' + h.duration_minutes + '</td>'; t.appendChild(tr); });
      var sc = el('div', 'tscroll'); sc.appendChild(t); box.appendChild(sc);
    }
    main.appendChild(box); nav.classList.add('hidden');
  }

  // ---------- Weak areas ----------
  function renderWeak() {
    var w = AN.weak();
    header('Progress management', 'Weak areas');
    kpis([
      { icon: '', label: 'Confidence 1–2', value: w.lowConfidence.length, color: '#d63031' },
      { icon: '', label: 'Many attempts, low confidence', value: w.frequentLow.length, color: '#e17055' },
      { icon: '', label: 'Overdue revisions', value: w.overdue.length, color: '#fdcb6e' },
      { icon: '', label: 'Repeatedly revised', value: w.repeated.length, color: '#6c5ce7' }
    ]);
    var g = el('div', 'dgrid');
    [['Low confidence (1–2)', w.lowConfidence, 'Rated 1 or 2 on the last attempt.'], ['Frequently attempted, still low', w.frequentLow, '3+ attempts and confidence 3 or less.'], ['Overdue revisions', w.overdue, 'Revision date has passed.'], ['Repeatedly requiring revision', w.repeated, '3+ revisions and confidence 3 or less.']].forEach(function (x) {
      var c = card(x[0], x[1].length + ''), l = el('div', 'upn'); c.appendChild(el('p', 'muted small', x[2]));
      if (!x[1].length) l.appendChild(empty('None right now.'));
      x[1].forEach(function (p) { l.appendChild(qRow(p.question_id, 'conf ' + (p.confidence_level || '—') + ' · ' + p.attempt_count + ' att')); });
      c.appendChild(l); g.appendChild(c);
    });
    main.appendChild(g); nav.classList.add('hidden');
  }

  // ---------- Analytics ----------
  function renderAnalytics() {
    var c = AN.counts(), today = D.today(), day = DP.day(today), wk = AN.week(today), comp = RV.compliance(), rc = RV.categories();
    header('Progress management', 'Analytics');
    main.appendChild(el('h3', 'sec', 'A. Overall preparation'));
    kpis([
      { icon: '', label: 'Total', value: c.total, color: '#6c5ce7', onclick: function () { go('#/list/all'); } },
      { icon: '', label: 'Practised', value: c.practised, color: '#00b894', onclick: function () { go('#/list/practised'); } },
      { icon: '', label: 'Confident', value: c.confident, color: '#fdcb6e', onclick: function () { go('#/list/confident'); } },
      { icon: '', label: 'Remaining', value: c.remaining, color: '#e17055', onclick: function () { go('#/list/remaining'); } }
    ]);
    kpis([
      { icon: '', label: 'Not started', value: c.NOT_STARTED, color: '#b2bec3' },
      { icon: '', label: 'Learning', value: c.LEARNING, color: '#0984e3' },
      { icon: '', label: 'Practised (not yet confident)', value: c.PRACTISED, color: '#00b894' },
      { icon: '', label: 'Unique covered · remaining', value: c.practised + ' · ' + c.remaining, color: '#6c5ce7' }
    ]);
    var g0 = el('div', 'dgrid'), cv = card('Coverage', '(practised + confident) / ' + c.total), ms = card('Mastery', 'confident / ' + c.total);
    var r1 = el('div', 'ov'); add(r1, ring(c.coverage, pct(Math.round(c.coverage * 100) / 100), 'coverage')); cv.appendChild(r1);
    var r2 = el('div', 'ov'); add(r2, ring(c.mastery, pct(Math.round(c.mastery * 100) / 100), 'mastery', '#e0a800')); ms.appendChild(r2);
    add(g0, cv, ms); main.appendChild(g0);

    main.appendChild(el('h3', 'sec', 'B. Topic-wise'));
    var tb = card('Topics', 'Confidence distribution of rated questions'); tb.classList.add('wide');
    tb.appendChild(legend([[1, '#d63031'], [2, '#e17055'], [3, '#b2bec3'], [4, '#74b9ff'], [5, '#0984e3']].map(function (x) { return ['Conf ' + x[0] + ' · ' + PR.confLabel(x[0]), x[1]]; })));
    var t = el('table', 'htable'); t.innerHTML = '<tr><th>Topic</th><th>Total</th><th>Covered</th><th>Confident</th><th>Learning</th><th>Remaining</th><th>Coverage</th><th>Revision performance</th><th>Confidence</th></tr>';
    var CONF_C = { 1: '#d63031', 2: '#e17055', 3: '#b2bec3', 4: '#74b9ff', 5: '#0984e3' }, trv = LS.available() ? LS.topicRevision() : {};
    P.TOPICS.forEach(function (tp) {
      var s = AN.counts(tp), tr = el('tr'), rv = trv[tp];
      tr.innerHTML = '<td><i class="nav-dot" style="background:' + TM[tp].color + '"></i>' + TM[tp].name + '</td><td>' + s.total + '</td><td>' + s.practised + '</td><td>' + s.confident + '</td><td>' + s.LEARNING + '</td><td>' + s.remaining + '</td><td>' + pct(Math.round(s.coverage * 100) / 100) + '</td><td>' + (rv && rv.count ? rv.count + ' · avg ' + rv.avg.toFixed(1) + '/5' : '—') + '</td>';
      var td = el('td'); td.appendChild(stackBar([1, 2, 3, 4, 5].map(function (k) { return ['Confidence ' + k, s.conf[k], CONF_C[k]]; })));
      if (!Object.keys(s.conf).some(function (k) { return s.conf[k]; })) td.textContent = '—';
      tr.appendChild(td); t.appendChild(tr);
    });
    var sc = el('div', 'tscroll'); sc.appendChild(t); tb.appendChild(sc); main.appendChild(tb);

    main.appendChild(el('h3', 'sec', 'C. Today'));
    kpis([
      { icon: '', label: 'Daily target', value: day.target, color: '#6c5ce7' },
      { icon: '', label: 'Completed', value: day.done + ' (' + (day.pct == null ? '—' : pct(Math.round(day.pct * 100) / 100)) + ')', color: '#00b894' },
      { icon: '', label: 'Pending', value: Math.max(0, day.target - day.done), color: '#e17055' },
      { icon: '', label: 'Minutes planned / actual', value: (day.plannedMinutes || 0) + ' / ' + day.actualMinutes, color: '#0984e3' }
    ]);

    main.appendChild(el('h3', 'sec', 'D. This week'));
    var wc = card('Daily completion', 'Week of ' + fmt(wk.start)); wc.appendChild(weekBars(wk)); main.appendChild(wc);
    kpis([
      { icon: '', label: 'Planned / completed', value: wk.planned + ' / ' + wk.completed, color: '#6c5ce7' },
      { icon: '', label: 'Consistency (' + wk.hitDays + '/' + wk.scheduledDays + ' days)', value: wk.consistency == null ? '—' : Math.round(wk.consistency) + '%', color: '#0984e3' },
      { icon: '', label: 'Attempts · revisions', value: wk.attempts + ' · ' + wk.revisions, color: '#00b894' },
      { icon: '', label: 'Missed sessions', value: wk.missed, color: '#d63031' }
    ]);

    var sr = AN.sessionReport();
    kpis([
      { icon: '', label: 'Sessions scheduled \u00b7 pending', value: sr.scheduled + ' \u00b7 ' + sr.pending, color: '#6c5ce7' },
      { icon: '', label: 'Completed (early \u00b7 on time \u00b7 late)', value: sr.completed + ' (' + sr.early + ' \u00b7 ' + sr.on_time + ' \u00b7 ' + sr.late + ')', color: '#00b894' },
      { icon: '', label: 'Missed \u00b7 rescheduled', value: sr.missed + ' \u00b7 ' + sr.rescheduled, color: '#d63031' },
      { icon: '', label: 'Questions completed today (actual)', value: DP.day(D.today()).done, color: '#0984e3' }
    ]);
    main.appendChild(el('h3', 'sec', 'E. Revisions'));
    kpis([
      { icon: '', label: 'Due today', value: rc.dueToday.length, color: '#0984e3', onclick: function () { go('#/revisions'); } },
      { icon: '', label: 'Overdue', value: rc.overdue.length, color: '#d63031', onclick: function () { go('#/revisions'); } },
      { icon: '', label: 'Completed', value: rc.completed.length, color: '#00b894' },
      { icon: '', label: 'Compliance', value: comp.pct == null ? '—' : pct(Math.round(comp.pct * 100) / 100), color: '#6c5ce7' }
    ]);

    main.appendChild(el('h3', 'sec', 'F. Weak areas'));
    var w = AN.weak(); main.appendChild(el('p', '', w.uniqueCount + ' weak questions: ' + w.lowConfidence.length + ' low confidence, ' + w.frequentLow.length + ' frequently attempted, ' + w.overdue.length + ' overdue, ' + w.repeated.length + ' repeatedly revised. '));
    main.lastChild.appendChild(btn('Open Weak areas', 'linkbtn', function () { go('#/weak'); }));

    main.appendChild(el('h3', 'sec', 'G. Practice activity'));
    var tabs = el('div', 'tktabs big'); [7, 30].forEach(function (n) { tabs.appendChild(btn('Last ' + n + ' days', 'tkt' + (actRange === n ? ' on' : ''), function () { actRange = n; route(); })); });
    var ac = card('Attempts per day by topic'); ac.querySelector('h3').appendChild(tabs); ac.appendChild(activityChart(actRange)); main.appendChild(ac);

    main.appendChild(el('h3', 'sec', 'H. Learning activity (actual completion dates)'));
    main.appendChild(dailyActivityCard());
    main.appendChild(overallActivityCard());

    main.appendChild(el('h3', 'sec', 'I. Date-wise tracker'));
    main.appendChild(dateTracker(30));
    nav.classList.add('hidden');
  }
  /* One row per calendar date, three activities in separate columns. Click a date for its full history. */
  function dateTracker(n) {
    var rows = LS.range(n).reverse(), c = card('Daily tracker', 'Last ' + n + ' days · tap a row'); c.classList.add('wide');
    var t = el('table', 'htable click');
    t.innerHTML = '<tr><th>Date</th><th>Planned (new)</th><th>Revision</th><th>Random challenge</th><th>Total</th><th>New covered (plan + challenge)</th><th>Sessions</th><th>Target</th><th>XP</th><th>Study min</th><th>Streak</th></tr>';
    rows.forEach(function (r) {
      var tr = el('tr'); tr.tabIndex = 0;
      tr.innerHTML = '<td>' + esc(fmt(r.date)) + '</td><td>' + r.planned + '</td><td>' + r.revision + '</td><td>' + r.challenge + '</td><td><b>' + r.total + '</b></td><td>' + r.newUnique + (r.newChallenge ? ' (' + r.newPlanned + ' + ' + r.newChallenge + ')' : '') + '</td><td>' + r.sessions + '</td><td>' + (r.achievement == null ? '—' : Math.round(r.achievement) + '%') + '</td><td>' + r.xp + '</td><td>' + r.minutes + '</td><td>' + (r.streak ? 'Yes' : '') + '</td>';
      tr.onclick = function () { go('#/day/' + r.date); }; tr.onkeydown = function (e) { if (e.key === 'Enter') go('#/day/' + r.date); };
      t.appendChild(tr);
    });
    var sc = el('div', 'tscroll'); sc.appendChild(t); c.appendChild(sc);
    return c;
  }

  // ---------- Settings ----------
  function renderSettings() {
    var s = S.Settings.get();
    header('Progress management', 'Study plan settings');
    var f = el('form', 'card settings');
    function field(label, inp, hint) { var l = el('label', 'fld'); add(l, el('span', '', label), inp, hint ? el('small', 'muted', hint) : null); f.appendChild(l); return inp; }
    function num(v, min, max) { var i = el('input', 'search'); i.type = 'number'; i.min = min; i.max = max; i.value = v; i.required = true; return i; }
    var start = el('input', 'search'); start.type = 'time'; start.value = s.study_start_time;
    field('Study start time', start);
    var dur = field('Daily study duration (minutes)', num(s.daily_duration_minutes, 15, 720));
    var js = field('JavaScript questions per day', num(s.javascript_daily_target, 0, 50));
    var ts = field('TypeScript questions per day', num(s.typescript_daily_target, 0, 50));
    var ng = field('Angular questions per day', num(s.angular_daily_target, 0, 50));
    var total = el('div', 'muted small'); f.appendChild(total);
    function updTotal() { total.textContent = 'Daily new-question target: ' + ((+js.value || 0) + (+ts.value || 0) + (+ng.value || 0)) + ' (the sum of the three topics).'; }
    [js, ts, ng].forEach(function (i) { i.oninput = updTotal; }); updTotal();
    var days = el('div', 'daypick'), names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], boxes = [];
    names.forEach(function (n, i) { var l = el('label', 'dp'), c = el('input'); c.type = 'checkbox'; c.checked = s.study_days.indexOf(i) > -1; boxes.push(c); add(l, c, el('span', '', n)); days.appendChild(l); });
    field('Study days', days);
    var rev = el('select', 'search'); var none = el('option', '', 'No weekly review'); none.value = ''; rev.appendChild(none);
    names.forEach(function (n, i) { var o = el('option', '', n); o.value = i; if (+s.weekly_review_day === i && s.weekly_review_day !== null && s.weekly_review_day !== '') o.selected = true; rev.appendChild(o); });
    field('Weekly review day', rev, 'No new questions on this day.');
    var rmin = field('Revision session duration (minutes)', num(s.revision_settings.revision_minutes, 0, 240));
    var mode = el('select', 'search');
    [['previous_day', 'Revise the previous day once (recommended)'], ['spaced', 'Spaced by confidence (1/2/3/7/15 days)']].forEach(function (o) { var op = el('option', '', o[1]); op.value = o[0]; op.selected = (s.revision_settings.mode || 'previous_day') === o[0]; mode.appendChild(op); });
    field('Revision style', mode, 'Previous day: everything you cover today is revised once tomorrow. Spaced: the gap depends on your confidence.');
    var rmax = field('Max revisions per study day (spaced style only)', num(s.revision_settings.max_revisions_per_day, 0, 100));
    var iv = el('div', 'ivgrid'), ivs = {};
    [1, 2, 3, 4, 5].forEach(function (k) { var l = el('label', 'fld sm'); ivs[k] = num(s.revision_settings.intervals[k], 1, 120); add(l, el('span', '', 'Conf ' + k + ' (days)'), ivs[k]); iv.appendChild(l); });
    field('Revision intervals (spaced style only)', iv);
    function ivShow() { var sp = mode.value === 'spaced'; iv.parentNode.style.display = sp ? '' : 'none'; rmax.parentNode.style.display = sp ? '' : 'none'; }
    mode.onchange = ivShow; ivShow();
    var save = btn('Save settings', 'btn'); save.type = 'submit';
    add(f, save, el('p', 'muted small', 'Saving never deletes progress or history. Past days stay as they were; today’s plan is rebuilt only if you have not started it; future days follow the new settings automatically.'));
    f.onsubmit = function (e) {
      e.preventDefault();
      var sd = []; boxes.forEach(function (b, i) { if (b.checked) sd.push(i); });
      var intervals = {}; [1, 2, 3, 4, 5].forEach(function (k) { intervals[k] = Math.max(1, +ivs[k].value || 1); });
      var ns = { study_start_time: start.value || '07:00', daily_duration_minutes: +dur.value, javascript_daily_target: +js.value, typescript_daily_target: +ts.value, angular_daily_target: +ng.value,
        study_days: sd, weekly_review_day: rev.value === '' ? null : +rev.value,
        revision_settings: { intervals: intervals, revision_minutes: +rmin.value, max_revisions_per_day: +rmax.value, review_day_max_revisions: s.revision_settings.review_day_max_revisions, mode: mode.value, plan_version: 3 } };
      S.Settings.save(ns).then(function (rebuilt) { toast(rebuilt === false ? 'Saved. Today’s started plan is kept; changes apply from tomorrow.' : 'Settings saved'); route(); });
    };
    main.appendChild(f);
    var reset = btn('Restore default plan (5 / 3 / 6, every day)', 'btn ghost', function () { if (confirm('Restore default settings? Progress is kept.')) S.Settings.save(P.DEFAULT_SETTINGS).then(function () { toast('Defaults restored'); route(); }); });
    main.appendChild(reset);

    var rc = card('Reminders');
    rc.appendChild(el('p', 'muted', 'Browser notifications when a session starts, a daily summary of due revisions, and reminders for rescheduled days. They arrive while this site is open in a tab (it can be in the background).'));
    if (!Reminders.supported()) rc.appendChild(el('p', '', 'This browser does not support notifications.'));
    else if (Reminders.on()) { rc.appendChild(el('p', 'good-line', 'Reminders are on.')); rc.appendChild(btn('Turn off reminders', 'btn ghost', function () { Reminders.disable(); route(); })); }
    else rc.appendChild(btn('Turn on reminders', 'btn', function () { Reminders.enable().then(route); }));
    main.appendChild(rc);
    var acc = card('Account & data');
    if (S.backend.mode === 'supabase') {
      acc.appendChild(el('p', '', 'Signed in as ' + S.Auth.displayName() + '. Data is stored in Supabase.'));
      var local = new window.Store.LocalBackend();
      if (local.db.progress.length || local.db.practice_history.length) acc.appendChild(btn('Import ' + local.db.progress.length + ' progress records from this browser', 'btn ghost', function () { importLocal(local); }));
      acc.appendChild(btn('Sign out', 'btn ghost', function () { S.Auth.signOut().then(function () { location.hash = '#/'; location.reload(); }); }));
    } else acc.appendChild(el('p', '', 'Local mode: data is stored in this browser. Configure Supabase (see README) to enable sign-in and cloud sync.'));
    main.appendChild(acc);
    nav.classList.add('hidden');
  }
  function importLocal(local) {
    var rows = local.db.progress.filter(function (p) { return p.status !== 'NOT_STARTED'; });
    if (!confirm('Import ' + rows.length + ' question statuses from this browser? Existing cloud records for those questions are overwritten.')) return;
    rows.reduce(function (pr, p) { return pr.then(function () { return S.backend.upsertProgress({ question_id: p.question_id, status: p.status, confidence_level: p.confidence_level, attempt_count: p.attempt_count, first_practised_at: p.first_practised_at, last_practised_at: p.last_practised_at, next_revision_at: p.next_revision_at, total_revision_count: p.total_revision_count }); }); }, Promise.resolve())
      .then(function () {
        var revs = local.db.revision_schedule.filter(function (r) { return r.revision_status === 'pending' && !RV.pendingFor(r.question_id); }).map(function (r) { return { question_id: r.question_id, revision_date: r.revision_date, revision_status: 'pending' }; });
        return revs.length ? S.backend.insert('revision_schedule', revs) : null;
      }).then(S.reload).then(function () { toast('Imported ' + rows.length + ' records'); route(); }).catch(S.onError);
  }

  // ---------- Login ----------
  function renderLogin() {
    document.body.classList.add('auth');
    main.innerHTML = '';
    var c = el('div', 'login card');
    add(c, el('div', 'logo', '◆'), el('h1', '', 'Interview Prep'), el('p', 'muted', 'Sign in to sync your study plan, progress and revisions.'));
    var f = el('form', 'login-form'); f.noValidate = true;
    var phoneRow = el('div', 'phone-row');
    var cc = el('select', 'search cc');
    [['91', '+91 India'], ['1', '+1 US/Canada'], ['44', '+44 UK'], ['971', '+971 UAE'], ['65', '+65 Singapore'], ['61', '+61 Australia']].forEach(function (o) { var op = el('option', '', o[1]); op.value = o[0]; cc.appendChild(op); });
    var ph = el('input', 'search'); ph.type = 'tel'; ph.inputMode = 'numeric'; ph.placeholder = 'Mobile number'; ph.autocomplete = 'tel-national'; ph.maxLength = 15;
    add(phoneRow, cc, ph);
    var pw = el('input', 'search'); pw.type = 'password'; pw.placeholder = 'Password (min 6 characters)'; pw.autocomplete = 'current-password';
    var msg = el('p', 'login-msg'); msg.setAttribute('role', 'status');
    add(f, phoneRow, pw);
    function say(text, bad) { msg.textContent = text; msg.className = 'login-msg ' + (bad ? 'bad' : 'good'); }
    function digits() { return ph.value.replace(/\D/g, '').replace(/^0+/, ''); }
    function friendly(e) {
      var m = (e && e.message) || String(e);
      if (/invalid login credentials/i.test(m)) return 'Wrong mobile number or password. New here? Click Create account.';
      if (/already registered|already been registered|already exists/i.test(m)) return 'This mobile number already has an account. Click Sign in.';
      if (/rate limit|too many|for security purposes/i.test(m)) return 'Please wait a minute before trying again.';
      return m;
    }
    function valid() {
      var d = digits();
      if (!d) { say('Enter your mobile number.', true); ph.focus(); return false; }
      if (cc.value === '91' ? !/^[6-9]\d{9}$/.test(d) : !/^\d{6,14}$/.test(d)) { say(cc.value === '91' ? 'Enter a valid 10-digit Indian mobile number.' : 'That mobile number does not look right.', true); ph.focus(); return false; }
      if (pw.value.length < 6) { say('Password must be at least 6 characters.', true); pw.focus(); return false; }
      return true;
    }
    function busy(b, on) { b.disabled = on; }
    var bIn = btn('Sign in', 'btn', function () {
      if (!valid()) return; busy(bIn, true); say('Signing in…');
      S.Auth.signInPhone(cc.value, digits(), pw.value).catch(function (e) { say(friendly(e), true); }).then(function () { busy(bIn, false); });
    });
    bIn.type = 'submit';
    var bUp = btn('Create account', 'btn ghost', function () {
      if (!valid()) return; busy(bUp, true); say('Creating your account…');
      S.Auth.signUpPhone(cc.value, digits(), pw.value).then(function (d) {
        say(d && d.session ? 'Account created. Signing you in…' : 'Account created. Click Sign in.');
      }).catch(function (e) { say(friendly(e), true); }).then(function () { busy(bUp, false); });
    });
    f.onsubmit = function (e) { e.preventDefault(); bIn.click(); };
    var row = el('div', 'acts');
    add(row, bIn, bUp);
    f.appendChild(el('p', 'muted small', 'Your mobile number is your login ID. No SMS is sent. Keep your password safe; it cannot be reset by SMS.'));
    add(f, row, msg);
    c.appendChild(f); main.appendChild(c);
    nav.classList.add('hidden');
  }

  // ---------- router ----------
  function route() {
    var h = location.hash || '#/';
    var legacy = h.match(/^#q=([\w-]+)/); if (legacy) { location.replace('#/q/' + legacy[1]); return; }
    if (S.Auth.configured() && !S.Auth.user) { renderLogin(); return; }
    document.body.classList.remove('auth');
    var parts = h.replace(/^#\/?/, '').split('/'), r = parts[0] || 'dashboard', active = r, cur = null;
    main.innerHTML = ''; hideTip();
    try {
      if (r === 'dashboard' || r === '') renderDashboard();
      else if (r === 'planner') { renderPlanner(parts[1]); active = 'planner'; }
      else if (r === 'week' || r === 'month') { r === 'week' ? renderWeek(parts[1]) : renderMonth(parts[1]); active = 'planner'; }
      else if (r === 'session') { renderSession(parts[1], parts[2]); active = 'planner'; var rr = DP.questionsOf(parts[1])[+parts[2] || 0]; cur = rr && rr.question_id; }
      else if (r === 'q') { renderQuestion(parts[1]); cur = parts[1]; active = Q.get(parts[1]) ? Q.get(parts[1]).topic : null; }
      else if (r === 'list') { renderQList(parts[1] || 'all'); active = parts[1] || 'all'; }
      else if (r === 'progress') { renderProgress(parts[1]); active = parts[1] === 'completed' ? 'practised' : 'remaining'; }
      else if (r === 'revisions') renderRevisions();
      else if (r === 'revise') { renderRevise(); active = 'revisions'; }
      else if (r === 'challenge') renderChallenge(parts[1]);
      else if (r === 'achievements') renderAchievements();
      else if (r === 'day') { renderDay(parts[1]); active = 'analytics'; }
      else if (r === 'history') renderHistory();
      else if (r === 'weak') renderWeak();
      else if (r === 'analytics') renderAnalytics();
      else if (r === 'settings') renderSettings();
      else { renderDashboard(); active = 'dashboard'; }
    } catch (e) { S.onError(e); main.appendChild(empty('This screen failed to load. Try refreshing.')); }
    renderNav(active); renderList(cur); openPanel(false); updateProg(); liveRing();
  }
  S.onAuthChange = function () { boot(); };
  /* Server data arrived in the background: redraw unless the user is typing or a dialog is open. */
  S.onLiveUpdate = function () {
    var ae = document.activeElement;
    if ($('modal').classList.contains('on') || (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName) && ae !== document.body)) { setTimeout(S.onLiveUpdate, 1500); return; }
    var y = window.scrollY; route(); window.scrollTo(0, y);
  };

  // ---------- events ----------
  function setSeg() { seg.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-f') === filter); }); }
  seg.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; filter = b.getAttribute('data-f'); setSeg(); renderList(); });
  $('dseg').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return; diffF = b.getAttribute('data-d');
    $('dseg').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); }); renderList();
  });
  list.addEventListener('click', function (e) { var b = e.target.closest('.item'); if (!b) return; go('#/q/' + b.getAttribute('data-id')); });
  q.addEventListener('input', function () { term = q.value.toLowerCase().trim(); renderList(); });
  $('menu').onclick = function () { openPanel(true); };
  scrim.onclick = function () { openPanel(false); };
  $('drawer-close').onclick = function () { openPanel(false); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && panel.classList.contains('open')) openPanel(false); });
  $('sidenav').addEventListener('click', function () { openPanel(false); });
  document.addEventListener('keydown', function (e) {
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || $('modal').classList.contains('on')) return;
    if (nav.classList.contains('hidden')) return;
    if (e.key === 'ArrowRight' && !$('next').disabled) $('next').click();
    if (e.key === 'ArrowLeft' && !$('prev').disabled) $('prev').click();
  });
  window.addEventListener('hashchange', route);
  // Roll the plan over when the app is left open past midnight.
  var lastDay = D.today();
  setInterval(function () { if (D.today() !== lastDay && S.data) { lastDay = D.today(); S.DayPlanner.ensureToday().then(route); } Reminders.check(); }, 60000);

  var booting = false;
  function boot() {
    if (booting) return; booting = true;
    main.innerHTML = ''; main.appendChild(el('div', 'loading', 'Loading your study plan…'));
    S.Auth.init().then(function () {
      if (S.Auth.configured() && !S.Auth.user) { booting = false; route(); return; }
      return S.init().then(function () { booting = false; setSeg(); route(); Reminders.check(); });
    }).catch(function (e) { booting = false; S.onError(e); main.innerHTML = ''; main.appendChild(empty('Could not load data: ' + (e && e.message || e) + '. Check your connection and refresh.')); });
  }
  window.App = { route: route, boot: boot };
  boot();
})();
