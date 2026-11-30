/* UI: routing and screens. Uses Services only. */
(function () {
  'use strict';
  var S = window.Services, P = window.Planner, D = P.date, TM = S.TOPIC_META;
  var Q = S.Questions, PR = S.Progress, RV = S.Revisions, DP = S.DayPlanner, AN = S.Analytics, H = S.History;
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
  function kpis(items) { var k = el('div', 'kpis'); items.forEach(function (x) { var c = el(x.onclick ? 'button' : 'div', 'kpi' + (x.onclick ? ' click' : '')); c.style.setProperty('--k', x.color); add(c, el('div', 'ic', x.icon)); var t = el('div'); add(t, el('b', '', String(x.value)), el('span', '', x.label)); c.appendChild(t); if (x.onclick) { c.type = 'button'; c.onclick = x.onclick; } k.appendChild(c); }); main.appendChild(k); }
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
          Reminders.send('session:' + s.id, '⏰ ' + s.session_title + ' session now', st.pending + ' question' + (st.pending === 1 ? '' : 's') + ' to practise (' + hm(s.start_time) + '–' + hm(s.end_time) + ').', '#/planner');
        if (/^Rescheduled: /.test(s.session_title) && st.pending)
          Reminders.send('resched:' + s.id, '📅 Rescheduled for today', s.session_title.replace('Rescheduled: ', '') + ': ' + st.pending + ' question(s) moved to today.', '#/planner');
      });
      var c = RV.categories(today), due = c.dueToday.length, over = c.overdue.length;
      if (due + over > 0 && hhmm >= hm(S.Settings.get().study_start_time))
        Reminders.send('revisions:' + today, '🔁 Revisions due today', due + ' due' + (over ? ', ' + over + ' overdue' : '') + '. Open the Revision tracker.', '#/revisions');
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
    ['Main', [['dashboard', 'Dashboard', '#/'], ['planner', 'Day Planner', '#/planner']]],
    ['Question Tracker', [['all', 'All Questions', '#/list/all'], ['practised', 'Practised', '#/list/practised'], ['confident', 'Confident', '#/list/confident'], ['remaining', 'Remaining', '#/list/remaining']]],
    ['Topics', [['js', 'JavaScript', '#/list/js'], ['ts', 'TypeScript', '#/list/ts'], ['ng', 'Angular', '#/list/ng']]],
    ['Progress Management', [['revisions', 'Revision Tracker', '#/revisions'], ['history', 'Practice History', '#/history'], ['weak', 'Weak Areas', '#/weak'], ['analytics', 'Analytics', '#/analytics'], ['settings', 'Study Plan Settings', '#/settings']]]
  ];
  function renderNav(active) {
    var n = $('sidenav'); n.innerHTML = '';
    var c = AN.counts(), badge = { all: c.total, practised: c.practised, confident: c.confident, remaining: c.remaining, revisions: RV.due().length };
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
    if (cur) acts.push(btn('\u25B6 ' + (cur.stats.status === 'in_progress' ? 'Continue' : 'Start') + ' ' + cur.s.session_title, 'btn', function () { startSession(cur.s); }));
    else if (c.remaining > 0) acts.push(btn('\u25B6 Next available session', 'btn', nextAvailable));
    else if (lastQ && Q.get(lastQ)) acts.push(btn('\u25B6 Continue Q' + Q.get(lastQ).number, 'btn', function () { go('#/q/' + lastQ); }));
    acts.push(btn('Day Planner', 'btn ghost', function () { go('#/planner'); }));
    acts.push(btn('☰ Browse', 'btn ghost', function () { openPanel(true); }));
    header('Senior Analyst · Interview Prep', 'Your prep dashboard', acts);
    modeBanner();
    kpis([
      { icon: '📚', label: 'Total questions', value: c.total, color: '#6c5ce7', onclick: function () { go('#/list/all'); } },
      { icon: '✅', label: 'Practised', value: c.practised, color: '#00b894', onclick: function () { go('#/list/practised'); } },
      { icon: '⭐', label: 'Confident', value: c.confident, color: '#fdcb6e', onclick: function () { go('#/list/confident'); } },
      { icon: '⏳', label: 'Remaining', value: c.remaining, color: '#e17055', onclick: function () { go('#/list/remaining'); } }
    ]);
    var g = el('div', 'dgrid'); main.appendChild(g);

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

    // Overall analytics (existing ring card)
    var ov = card('Overall progress', c.practised + ' of ' + c.total), ob = el('div', 'ov');
    ob.appendChild(ring(c.coverage, Math.round(c.coverage) + '%', 'coverage'));
    var lg2 = el('div', 'legend');
    function legRow(name, color, val) { var r = el('div', 'lg'); r.style.setProperty('--c', color); var a = el('span'); add(a, el('i'), document.createTextNode(name)); add(r, a, el('span', '', val)); lg2.appendChild(r); }
    P.TOPICS.forEach(function (t) { var s = AN.counts(t); legRow(TM[t].name, TM[t].color, s.practised + ' / ' + s.total); });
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

    // Revision due today
    var due = RV.due(today), rc = card('Revision due today', due.length + ' due'), rl = el('div', 'upn');
    if (!due.length) rl.appendChild(empty('No revisions due. Nice.'));
    due.slice(0, 6).forEach(function (r) { rl.appendChild(qRow(r.question_id, (r.revision_date < today ? 'Overdue · ' : '') + 'conf ' + (PR.get(r.question_id).confidence_level || '—'))); });
    if (due.length > 6) rl.appendChild(btn('View all ' + due.length, 'linkbtn', function () { go('#/revisions'); }));
    rc.appendChild(rl); g.appendChild(rc);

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

    // Activity chart (overall analytics)
    var ac = card('Practice activity', 'Last 7 days'); ac.classList.add('wide'); ac.appendChild(activityChart(7)); g.appendChild(ac);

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
      if (p.status === 'CONFIDENT') row.appendChild(el('span', 'tkc', '⭐'));
      if (p.status === 'LEARNING') row.appendChild(el('span', 'chip st-learning', 'Learning'));
      row.appendChild(btn('Open', 'tko', function (e) { e.preventDefault(); go('#/q/' + qq.id); }));
      tl.appendChild(row);
    });
    tk.appendChild(tl); return tk;
  }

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
  function startSession(s) { DP.start(s).then(function () { var qs = DP.questionsOf(s.id), i = 0; qs.some(function (x, k) { if (x.completion_status === 'pending') { i = k; return true; } return false; }); go('#/session/' + s.id + '/' + i); }); }
  function renderPlanner(date) {
    date = date || D.today();
    var today = D.today(), day = DP.day(date);
    header('Day Planner', fmtLong(date), [
      btn('← Previous', 'btn ghost', function () { go('#/planner/' + D.addDays(date, -1)); }),
      btn('Today', date === today ? 'btn' : 'btn ghost', function () { go('#/planner'); }),
      btn('Next →', 'btn ghost', function () { go('#/planner/' + D.addDays(date, 1)); }),
      btn('Week', 'btn ghost', function () { go('#/week/' + date); }),
      btn('Month', 'btn ghost', function () { go('#/month/' + date.slice(0, 7)); }),
      btn('\u25B6 Next available', 'btn', nextAvailable)
    ]);
    var overdue = RV.categories(date).overdue.length;
    kpis([
      { icon: '🎯', label: 'Daily target', value: day.target, color: '#6c5ce7' },
      { icon: '\u2705', label: 'Completed this day', value: day.done, color: '#00b894' },
      { icon: '⏳', label: 'Remaining today', value: Math.max(0, day.target - day.done), color: '#e17055' },
      { icon: '📈', label: 'Achievement', value: day.pct == null ? '—' : pct(day.pct), color: '#0984e3' }
    ]);
    kpis([
      { icon: '⏱', label: 'Planned minutes', value: day.plannedMinutes || 0, color: '#6c5ce7' },
      { icon: '⌛', label: 'Actual minutes', value: day.actualMinutes, color: '#00b894' },
      { icon: '🔁', label: 'Revisions due', value: day.revisionsDue, color: '#fdcb6e' },
      { icon: '⚠', label: 'Overdue', value: overdue, color: '#d63031' }
    ]);
    if (day.type === 'review' && !day.sessions.length && date > today) main.appendChild(el('div', 'banner', 'Weekly review day: pending questions from the week, revisions and weak questions. No new questions.'));
    if (!day.sessions.length) {
      main.appendChild(empty(date < today ? 'Nothing was planned for this day.' : day.type === 'off' ? 'Rest day. No sessions planned.' : day.type === 'review' ? 'Weekly review sessions are generated on the day.' : 'All questions are covered. Only revisions remain.'));
    }
    // today's sessions all done: offer to keep going
    var openToday = day.sessions.some(function (x) { return x.s.id && x.s.session_type !== 'revision' && x.stats.pending > 0 && (x.stats.status === 'upcoming' || x.stats.status === 'in_progress'); });
    if (date === today && day.sessions.length && !openToday && AN.counts().remaining > 0) {
      var ah = el('div', 'ahead'); add(ah, el('div', '', '\uD83C\uDF89 Today\u2019s sessions are done. Have more time?'), btn('Continue with next available sessions \u2192', 'btn', nextAvailable)); main.appendChild(ah);
    }
    // a future day that is still a projection can be started now
    if (date > today && day.sessions.some(function (x) { return x.projected; }) && day.target > 0) {
      var sa = el('div', 'ahead'); add(sa, el('div', '', 'These sessions are planned for ' + fmtLong(date) + '. You can study them now; the scheduled date is kept.'),
        btn('Start ' + D.parse(date).toLocaleDateString(undefined, { weekday: 'long' }) + '\u2019s sessions now', 'btn', function () { DP.materialize(date).then(function () { route(); toast('Sessions created. Start any of them below.'); }); }));
      main.appendChild(sa);
    }
    var grid = el('div', 'sessions');
    day.sessions.forEach(function (x) { grid.appendChild(sessionCard(x, date)); });
    main.appendChild(grid);
    if (date === today || date < today) {
      var miss = DP.missedHistory().slice(0, 10);
      if (miss.length) { var mc = card('Missed & rescheduled sessions', miss.length + ' recent'), ml = el('div', 'upn'); miss.forEach(function (s) { var r = el('div', 'ms'); add(r, el('span', 'ms-t', fmt(s.session_date) + ' · ' + s.session_title), s.rescheduled_to ? el('span', 'ms-c', '→ ' + fmt(s.rescheduled_to)) : null, sessChip(s.status)); ml.appendChild(r); }); mc.appendChild(ml); main.appendChild(mc); }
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
    if (!ids.length) ql.appendChild(empty(s.session_type === 'new' ? 'No questions assigned.' : x.projected ? 'Revisions are assigned on the day from the revision schedule.' : 'Nothing due.'));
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
      { icon: '🎯', label: 'Planned new questions', value: wk.planned, color: '#6c5ce7' },
      { icon: '✅', label: 'Completed', value: wk.completed, color: '#00b894' },
      { icon: '📈', label: 'Consistency', value: wk.consistency == null ? '—' : Math.round(wk.consistency) + '%', color: '#0984e3' },
      { icon: '⚠', label: 'Missed sessions', value: wk.missed, color: '#d63031' }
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
    if (p.status !== 'CONFIDENT') primary.appendChild(btn('⭐ Confident', 'btn ghost', function () { PR.markConfident(id, { duration: minutesOpen() }).then(function () { toast('Marked as Confident'); after(); }); }));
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
        var r = el('div', 'hrow'); add(r, el('b', '', '#' + h.attempt_number), el('span', '', fmt(h.practice_date)), el('span', 'chip ' + (h.practice_type === 'revision' ? 'ss-in_progress' : 'ss-upcoming'), h.practice_type === 'revision' ? 'Revision' : 'New'), el('span', '', 'Confidence ' + h.confidence_rating), el('span', 'muted', h.duration_minutes + ' min'));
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
  function renderSession(sid, i) {
    var s = DP.session(sid); if (!s) return go('#/planner');
    var rows = DP.questionsOf(sid); if (!rows.length) return go('#/planner/' + s.session_date);
    i = Math.max(0, Math.min(rows.length - 1, +i || 0));
    renderQuestion(rows[i].question_id, { s: s, rows: rows, i: i });
  }

  // ---------- Question lists ----------
  var LIST_TITLE = { all: 'All questions', practised: 'Practised questions', confident: 'Confident questions', remaining: 'Remaining questions', js: 'JavaScript', ts: 'TypeScript', ng: 'Angular' };
  var listTerm = '', listStatus = 'any', listDiff = 'any', listFor = '';
  var LIST_SUB = { all: 'Every question across the three topics.', practised: 'Questions you have practised, including confident ones.', confident: 'Questions you can explain independently.', remaining: 'Not started and Learning questions still to cover.' };
  var LIST_EMPTY = {
    practised: ['✅', 'Nothing practised yet', 'Start today’s first session. Each question you record shows up here.'],
    confident: ['⭐', 'No confident questions yet', 'After practising, mark a question Confident when you can explain it on your own.'],
    remaining: ['🎉', 'All questions covered', 'Every question is practised. Keep up with your revisions.']
  };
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
        } else { add(es, el('div', 'ei', '🔍'), el('h3', '', 'No matching questions'), el('p', 'muted', 'Try another word or choose a different status.')); es.appendChild(btn('Clear filters', 'btn ghost', function () { listTerm = ''; inp.value = ''; pillBtns.any.click(); diffBtns.any.click(); })); }
        box.appendChild(es); return;
      }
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
    var c = RV.categories(), comp = RV.compliance();
    header('Progress management', 'Revision tracker');
    kpis([
      { icon: '📅', label: 'Due today', value: c.dueToday.length, color: '#0984e3', onclick: function () { revTab = 'dueToday'; route(); } },
      { icon: '⚠', label: 'Overdue', value: c.overdue.length, color: '#d63031', onclick: function () { revTab = 'overdue'; route(); } },
      { icon: '🔜', label: 'Upcoming', value: c.upcoming.length, color: '#6c5ce7', onclick: function () { revTab = 'upcoming'; route(); } },
      { icon: '✅', label: comp.pct == null ? 'Completed' : 'Completed · ' + Math.round(comp.pct) + '% on time', value: c.completed.length, color: '#00b894', onclick: function () { revTab = 'completed'; route(); } }
    ]);
    var names = { dueToday: 'Due today', overdue: 'Overdue', upcoming: 'Upcoming', completed: 'Completed' };
    var tabs = el('div', 'tktabs big'); Object.keys(names).forEach(function (k) { tabs.appendChild(btn(names[k] + ' (' + c[k].length + ')', 'tkt' + (revTab === k ? ' on' : ''), function () { revTab = k; route(); })); });
    main.appendChild(tabs);
    var box = el('div', 'card'), l = el('div', 'upn'), rows = c[revTab];
    if (!rows.length) l.appendChild(empty(revTab === 'completed' ? 'No revisions completed yet.' : 'Nothing ' + names[revTab].toLowerCase() + '.'));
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
    main.appendChild(el('p', 'muted small', 'Intervals by confidence: ' + [1, 2, 3, 4, 5].map(function (k) { return k + ' → ' + S.Settings.get().revision_settings.intervals[k] + 'd'; }).join(' · ') + '. Revisions only complete when you record them.'));
    nav.classList.add('hidden');
  }

  // ---------- Practice history ----------
  var hTopic = 'all', hType = 'all';
  function renderHistory() {
    header('Progress management', 'Practice history');
    var all = H.all();
    var today = D.today(), wk = D.weekStart(today);
    kpis([
      { icon: '📝', label: 'Total attempts', value: all.length, color: '#6c5ce7' },
      { icon: '📅', label: 'Today', value: H.onDate(today).length, color: '#0984e3' },
      { icon: '📆', label: 'This week', value: all.filter(function (h) { return h.practice_date >= wk; }).length, color: '#00b894' },
      { icon: '🔁', label: 'Revision attempts', value: all.filter(function (h) { return h.practice_type === 'revision'; }).length, color: '#fdcb6e' }
    ]);
    var ac = card('Daily activity', 'Last 30 days'); ac.appendChild(activityChart(30)); main.appendChild(ac);
    var f = el('div', 'filters'), s1 = el('select', 'search'), s2 = el('select', 'search');
    [['all', 'All topics']].concat(P.TOPICS.map(function (t) { return [t, TM[t].name]; })).forEach(function (o) { var e = el('option', '', o[1]); e.value = o[0]; e.selected = hTopic === o[0]; s1.appendChild(e); });
    [['all', 'New and revision'], ['new', 'New only'], ['revision', 'Revision only']].forEach(function (o) { var e = el('option', '', o[1]); e.value = o[0]; e.selected = hType === o[0]; s2.appendChild(e); });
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
      { icon: '📉', label: 'Confidence 1–2', value: w.lowConfidence.length, color: '#d63031' },
      { icon: '🔄', label: 'Many attempts, low confidence', value: w.frequentLow.length, color: '#e17055' },
      { icon: '⚠', label: 'Overdue revisions', value: w.overdue.length, color: '#fdcb6e' },
      { icon: '🔁', label: 'Repeatedly revised', value: w.repeated.length, color: '#6c5ce7' }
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
      { icon: '📚', label: 'Total', value: c.total, color: '#6c5ce7', onclick: function () { go('#/list/all'); } },
      { icon: '✅', label: 'Practised', value: c.practised, color: '#00b894', onclick: function () { go('#/list/practised'); } },
      { icon: '⭐', label: 'Confident', value: c.confident, color: '#fdcb6e', onclick: function () { go('#/list/confident'); } },
      { icon: '⏳', label: 'Remaining', value: c.remaining, color: '#e17055', onclick: function () { go('#/list/remaining'); } }
    ]);
    var g0 = el('div', 'dgrid'), cv = card('Coverage', '(practised + confident) / ' + c.total), ms = card('Mastery', 'confident / ' + c.total);
    var r1 = el('div', 'ov'); add(r1, ring(c.coverage, pct(Math.round(c.coverage * 100) / 100), 'coverage')); cv.appendChild(r1);
    var r2 = el('div', 'ov'); add(r2, ring(c.mastery, pct(Math.round(c.mastery * 100) / 100), 'mastery', '#e0a800')); ms.appendChild(r2);
    add(g0, cv, ms); main.appendChild(g0);

    main.appendChild(el('h3', 'sec', 'B. Topic-wise'));
    var tb = card('Topics', 'Confidence distribution of rated questions'); tb.classList.add('wide');
    tb.appendChild(legend([[1, '#d63031'], [2, '#e17055'], [3, '#b2bec3'], [4, '#74b9ff'], [5, '#0984e3']].map(function (x) { return ['Conf ' + x[0] + ' · ' + PR.confLabel(x[0]), x[1]]; })));
    var t = el('table', 'htable'); t.innerHTML = '<tr><th>Topic</th><th>Total</th><th>Practised</th><th>Confident</th><th>Remaining</th><th>Completion</th><th>Confidence</th></tr>';
    var CONF_C = { 1: '#d63031', 2: '#e17055', 3: '#b2bec3', 4: '#74b9ff', 5: '#0984e3' };
    P.TOPICS.forEach(function (tp) {
      var s = AN.counts(tp), tr = el('tr'); tr.innerHTML = '<td><i class="nav-dot" style="background:' + TM[tp].color + '"></i>' + TM[tp].name + '</td><td>' + s.total + '</td><td>' + s.practised + '</td><td>' + s.confident + '</td><td>' + s.remaining + '</td><td>' + pct(Math.round(s.coverage * 100) / 100) + '</td>';
      var td = el('td'); td.appendChild(stackBar([1, 2, 3, 4, 5].map(function (k) { return ['Confidence ' + k, s.conf[k], CONF_C[k]]; })));
      if (!Object.keys(s.conf).some(function (k) { return s.conf[k]; })) td.textContent = '—';
      tr.appendChild(td); t.appendChild(tr);
    });
    var sc = el('div', 'tscroll'); sc.appendChild(t); tb.appendChild(sc); main.appendChild(tb);

    main.appendChild(el('h3', 'sec', 'C. Today'));
    kpis([
      { icon: '🎯', label: 'Daily target', value: day.target, color: '#6c5ce7' },
      { icon: '✅', label: 'Completed', value: day.done + ' (' + (day.pct == null ? '—' : pct(Math.round(day.pct * 100) / 100)) + ')', color: '#00b894' },
      { icon: '⏳', label: 'Pending', value: Math.max(0, day.target - day.done), color: '#e17055' },
      { icon: '⏱', label: 'Minutes planned / actual', value: (day.plannedMinutes || 0) + ' / ' + day.actualMinutes, color: '#0984e3' }
    ]);

    main.appendChild(el('h3', 'sec', 'D. This week'));
    var wc = card('Daily completion', 'Week of ' + fmt(wk.start)); wc.appendChild(weekBars(wk)); main.appendChild(wc);
    kpis([
      { icon: '🎯', label: 'Planned / completed', value: wk.planned + ' / ' + wk.completed, color: '#6c5ce7' },
      { icon: '📈', label: 'Consistency (' + wk.hitDays + '/' + wk.scheduledDays + ' days)', value: wk.consistency == null ? '—' : Math.round(wk.consistency) + '%', color: '#0984e3' },
      { icon: '📝', label: 'Attempts · revisions', value: wk.attempts + ' · ' + wk.revisions, color: '#00b894' },
      { icon: '⚠', label: 'Missed sessions', value: wk.missed, color: '#d63031' }
    ]);

    var sr = AN.sessionReport();
    kpis([
      { icon: '\uD83D\uDCC5', label: 'Sessions scheduled \u00b7 pending', value: sr.scheduled + ' \u00b7 ' + sr.pending, color: '#6c5ce7' },
      { icon: '\u2705', label: 'Completed (early \u00b7 on time \u00b7 late)', value: sr.completed + ' (' + sr.early + ' \u00b7 ' + sr.on_time + ' \u00b7 ' + sr.late + ')', color: '#00b894' },
      { icon: '\u26A0', label: 'Missed \u00b7 rescheduled', value: sr.missed + ' \u00b7 ' + sr.rescheduled, color: '#d63031' },
      { icon: '\uD83D\uDCC8', label: 'Questions completed today (actual)', value: DP.day(D.today()).done, color: '#0984e3' }
    ]);
    main.appendChild(el('h3', 'sec', 'E. Revisions'));
    kpis([
      { icon: '📅', label: 'Due today', value: rc.dueToday.length, color: '#0984e3', onclick: function () { go('#/revisions'); } },
      { icon: '⚠', label: 'Overdue', value: rc.overdue.length, color: '#d63031', onclick: function () { go('#/revisions'); } },
      { icon: '✅', label: 'Completed', value: rc.completed.length, color: '#00b894' },
      { icon: '📈', label: 'Compliance', value: comp.pct == null ? '—' : pct(Math.round(comp.pct * 100) / 100), color: '#6c5ce7' }
    ]);

    main.appendChild(el('h3', 'sec', 'F. Weak areas'));
    var w = AN.weak(); main.appendChild(el('p', '', w.uniqueCount + ' weak questions: ' + w.lowConfidence.length + ' low confidence, ' + w.frequentLow.length + ' frequently attempted, ' + w.overdue.length + ' overdue, ' + w.repeated.length + ' repeatedly revised. '));
    main.lastChild.appendChild(btn('Open Weak areas', 'linkbtn', function () { go('#/weak'); }));

    main.appendChild(el('h3', 'sec', 'G. Practice activity'));
    var tabs = el('div', 'tktabs big'); [7, 30].forEach(function (n) { tabs.appendChild(btn('Last ' + n + ' days', 'tkt' + (actRange === n ? ' on' : ''), function () { actRange = n; route(); })); });
    var ac = card('Attempts per day by topic'); ac.querySelector('h3').appendChild(tabs); ac.appendChild(activityChart(actRange)); main.appendChild(ac);
    nav.classList.add('hidden');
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
    var rmax = field('Max revisions per study day', num(s.revision_settings.max_revisions_per_day, 0, 100));
    var iv = el('div', 'ivgrid'), ivs = {};
    [1, 2, 3, 4, 5].forEach(function (k) { var l = el('label', 'fld sm'); ivs[k] = num(s.revision_settings.intervals[k], 1, 120); add(l, el('span', '', 'Conf ' + k + ' (days)'), ivs[k]); iv.appendChild(l); });
    field('Revision intervals', iv);
    var save = btn('Save settings', 'btn'); save.type = 'submit';
    add(f, save, el('p', 'muted small', 'Saving never deletes progress or history. Past days stay as they were; today’s plan is rebuilt only if you have not started it; future days follow the new settings automatically.'));
    f.onsubmit = function (e) {
      e.preventDefault();
      var sd = []; boxes.forEach(function (b, i) { if (b.checked) sd.push(i); });
      var intervals = {}; [1, 2, 3, 4, 5].forEach(function (k) { intervals[k] = Math.max(1, +ivs[k].value || 1); });
      var ns = { study_start_time: start.value || '07:00', daily_duration_minutes: +dur.value, javascript_daily_target: +js.value, typescript_daily_target: +ts.value, angular_daily_target: +ng.value,
        study_days: sd, weekly_review_day: rev.value === '' ? null : +rev.value,
        revision_settings: { intervals: intervals, revision_minutes: +rmin.value, max_revisions_per_day: +rmax.value, review_day_max_revisions: s.revision_settings.review_day_max_revisions } };
      S.Settings.save(ns).then(function (rebuilt) { toast(rebuilt === false ? 'Saved. Today’s started plan is kept; changes apply from tomorrow.' : 'Settings saved'); route(); });
    };
    main.appendChild(f);
    var reset = btn('Restore default plan (5 / 3 / 6, Mon–Sat, Sunday review)', 'btn ghost', function () { if (confirm('Restore default settings? Progress is kept.')) S.Settings.save(P.DEFAULT_SETTINGS).then(function () { toast('Defaults restored'); route(); }); });
    main.appendChild(reset);

    var rc = card('Reminders');
    rc.appendChild(el('p', 'muted', 'Browser notifications when a session starts, a daily summary of due revisions, and reminders for rescheduled days. They arrive while this site is open in a tab (it can be in the background).'));
    if (!Reminders.supported()) rc.appendChild(el('p', '', 'This browser does not support notifications.'));
    else if (Reminders.on()) { rc.appendChild(el('p', 'good-line', '✅ Reminders are on.')); rc.appendChild(btn('Turn off reminders', 'btn ghost', function () { Reminders.disable(); route(); })); }
    else rc.appendChild(btn('🔔 Turn on reminders', 'btn', function () { Reminders.enable().then(route); }));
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
      else if (r === 'revisions') renderRevisions();
      else if (r === 'history') renderHistory();
      else if (r === 'weak') renderWeak();
      else if (r === 'analytics') renderAnalytics();
      else if (r === 'settings') renderSettings();
      else { renderDashboard(); active = 'dashboard'; }
    } catch (e) { S.onError(e); main.appendChild(empty('This screen failed to load. Try refreshing.')); }
    renderNav(active); renderList(cur); openPanel(false); updateProg();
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
