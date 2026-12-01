/* Spendwise — personal expense tracker. All data stays in localStorage. */
(() => {
  'use strict';
  const KEY = 'spendwise.v1';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const pad = n => String(n).padStart(2, '0');
  const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const monthOf = iso => iso.slice(0, 7);
  const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  const inr2 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
  const inr2f = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt = n => '₹' + (Math.abs(n) % 1 ? inr2f : inr).format(Math.abs(n));
  const fmtR = n => '₹' + inr.format(Math.round(Math.abs(n)));
  const fmtSigned = n => (n < 0 ? '−' : '') + fmt(n);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_L = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const monthLabel = (m, long) => { const [y, mo] = m.split('-'); return (long ? MONTHS_L : MONTHS)[+mo - 1] + ' ' + y; };
  const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
  const prettyDate = iso => {
    const t = todayISO();
    const y = new Date(); y.setDate(y.getDate() - 1);
    const yi = y.getFullYear() + '-' + pad(y.getMonth() + 1) + '-' + pad(y.getDate());
    if (iso === t) return 'Today';
    if (iso === yi) return 'Yesterday';
    const [Y, M, D] = iso.split('-').map(Number);
    const d = new Date(Y, M - 1, D);
    return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: Y !== new Date().getFullYear() ? 'numeric' : undefined });
  };

  const GOAL_KINDS = {
    investment: { label: 'Investments', icon: '📈', color: '#1e8449' },
    vacation: { label: 'Vacation', icon: '🏝️', color: '#2f7fb5' },
    purchase: { label: 'Big purchase', icon: '🎯', color: '#d94f7a' },
    emergency: { label: 'Emergency fund', icon: '🛟', color: '#c9a227' },
    other: { label: 'Other', icon: '💼', color: '#8e44ad' },
  };

  // ---------------- State ----------------
  let state = load();
  function blank() { return { version: 1, txns: [], goals: [], rules: [], customCategories: [], recurring: [] }; }
  function load() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && Array.isArray(s.txns)) return Object.assign(blank(), s); } catch (e) {}
    return blank();
  }
  function cacheLocal() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  function save() {
    state.updatedAt = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast('Could not save on this device — storage full?'); }
    Sync.schedule();
  }

  // ---------------- Cloud sync (Claude-hosted version) ----------------
  // Data lives in the viewer's private db subtree: one "meta" doc + one doc per month of transactions.
  const caps = { db: null, user: null, dictation: null, downloads: null, desktop: null, sample: null };
  const CLIENT = 'c' + Math.random().toString(36).slice(2, 10);
  const Sync = (() => {
    let col = null, ready = false, timer = null, flushing = false, again = false, written = {}, status = 'local';
    const PENDING = KEY + '.pending';
    function setStatus(s, note) {
      status = s;
      const el = document.getElementById('syncStatus');
      if (el) { el.dataset.s = s; el.title = note || ''; el.textContent = { local: 'On this device', connecting: 'Connecting…', saving: 'Saving…', synced: 'Synced', offline: 'Offline · saved here' }[s] || s; el.hidden = !col && s === 'local'; }
    }
    function toDocs(s) {
      const docs = { meta: { kind: 'meta', version: 1, updatedAt: s.updatedAt || 0, goals: s.goals, rules: s.rules, customCategories: s.customCategories, recurring: s.recurring } };
      for (const t of s.txns) { const k = 'tx-' + monthOf(t.date); (docs[k] = docs[k] || { kind: 'tx', txns: [] }).txns.push(t); }
      return docs;
    }
    function fromDocs(list) {
      const s = blank();
      for (const [id, d] of list) {
        if (id === 'meta') Object.assign(s, { goals: d.goals || [], rules: d.rules || [], customCategories: d.customCategories || [], recurring: d.recurring || [], updatedAt: d.updatedAt || 0 });
        else if (id.startsWith('tx-')) s.txns.push(...(d.txns || []));
      }
      return s;
    }
    const strip = d => { const c = Object.assign({}, d); delete c.by; return JSON.stringify(c); };
    function schedule() {
      try { localStorage.setItem(PENDING, '1'); } catch (e) {}
      if (!col || !ready) return;
      clearTimeout(timer); timer = setTimeout(flush, 600);
    }
    async function flush() {
      if (flushing) { again = true; return; }
      flushing = true; setStatus('saving');
      try {
        const docs = toDocs(state);
        for (const [id, body] of Object.entries(docs)) {
          const j = strip(body);
          if (written[id] === j) continue;
          await col.doc(id).set(Object.assign({}, body, { by: CLIENT }));
          written[id] = j;
        }
        for (const id of Object.keys(written)) if (!docs[id]) { await col.doc(id).delete(); delete written[id]; }
        try { localStorage.removeItem(PENDING); } catch (e) {}
        setStatus('synced');
      } catch (e) {
        if (e && e.code === 'quota_exceeded') { setStatus('offline', e.message); toast('Cloud storage is full — your latest changes are saved on this device only.', null, null, 9000); }
        else { setStatus('offline', e && e.message); setTimeout(() => schedule(), 5000 + Math.random() * 3000); }
      } finally {
        flushing = false;
        if (again) { again = false; flush(); }
      }
    }
    function adopt(snapDocs) {
      written = {};
      for (const [id, d] of snapDocs) written[id] = strip(d);
      state = fromDocs(snapDocs); cacheLocal();
    }
    function start(db, userId, onFirst) {
      col = db.collection('data/users/' + userId);
      setStatus('connecting');
      let first = true;
      const t = setTimeout(() => { if (first) { setStatus('offline', 'Can’t reach cloud storage yet'); } }, 10000);
      col.onSnapshot(snap => {
        if (first) {
          if (snap.metadata.fromCache) return;          // wait for the store's definitive answer
          first = false; clearTimeout(t); ready = true;
          const list = snap.docs.map(d => [d.id, d.data()]);
          let pending = false; try { pending = localStorage.getItem(PENDING) === '1'; } catch (e) {}
          const remote = list.length ? fromDocs(list) : null;
          const localHas = state.txns.length || state.goals.length || (state.recurring || []).length;
          if (!remote) { setStatus('synced'); if (localHas) flush(); }
          else if (pending && localHas && (state.updatedAt || 0) > (remote.updatedAt || 0)) {
            for (const [id, d] of list) written[id] = strip(d);
            flush();
          } else { adopt(list); setStatus('synced'); }
          onFirst(); return;
        }
        if (snap.metadata.hasPendingWrites) return;
        const foreign = snap.docChanges().some(c => c.type !== 'removed' && (c.doc.data() || {}).by !== CLIENT) ||
          snap.docChanges().some(c => c.type === 'removed' && written[c.doc.id]);
        if (foreign && !flushing) { adopt(snap.docs.map(d => [d.id, d.data()])); setStatus('synced'); runRecurring(); render(); toast('Updated from your other device'); }
      }, err => { clearTimeout(t); setStatus('offline', err && err.message); if (first) { first = false; onFirst(); } });
    }
    return { schedule, start, setStatus, get live() { return !!col; } };
  })();

  const ui = { view: 'home', month: monthOf(todayISO()), preview: [], imp: null };

  // ---------------- Categories ----------------
  function allCats() { return Cats.CATEGORIES.concat(state.customCategories || []); }
  function cat(id) { return allCats().find(c => c.id === id) || Cats.byId.other; }
  function allRules() {
    const r = (state.rules || []).slice();
    (state.customCategories || []).forEach(c => (c.kw || []).forEach(k => k && r.push({ match: k.toLowerCase(), category: c.id })));
    return r;
  }
  function classify(text, dir) { return Cats.classify(text, { dir, rules: allRules() }); }
  function catOptions(selected, withPots) {
    const groups = { expense: [], saving: [], income: [], transfer: [] };
    allCats().forEach(c => groups[c.kind || 'expense'].push(c));
    const opt = c => `<option value="${c.id}"${c.id === selected ? ' selected' : ''}>${c.icon} ${esc(c.name)}</option>`;
    let h = `<optgroup label="Spending">${groups.expense.map(opt).join('')}</optgroup>`;
    h += `<optgroup label="Money in">${groups.income.map(opt).join('')}</optgroup>`;
    h += `<optgroup label="Saving & other">${groups.saving.concat(groups.transfer).map(opt).join('')}</optgroup>`;
    if (withPots && state.goals.length) {
      h += `<optgroup label="Put into a pot">${state.goals.map(g => `<option value="pot:${g.id}"${selected === 'pot:' + g.id ? ' selected' : ''}>${GOAL_KINDS[g.kind].icon} ${esc(g.name)}</option>`).join('')}</optgroup>`;
    }
    return h;
  }
  function catIcon(c) { return `<span class="cat-ico" style="background:${c.color}22">${c.icon}</span>`; }

  // ---------------- Totals ----------------
  function monthTotals(m) {
    let spent = 0, income = 0, invested = 0;
    const byCat = {};
    for (const t of state.txns) {
      if (monthOf(t.date) !== m) continue;
      const k = cat(t.category).kind;
      const sign = t.dir === 'out' ? 1 : -1;
      if (k === 'expense') { spent += sign * t.amount; byCat[t.category] = (byCat[t.category] || 0) + sign * t.amount; }
      else if (k === 'income') income += -sign * t.amount;
      else if (k === 'saving') invested += sign * t.amount;
    }
    let potIn = 0;
    state.goals.forEach(g => g.entries.forEach(e => { if (monthOf(e.date) === m) potIn += e.amount; }));
    return { spent, income, saved: invested + potIn, byCat };
  }

  // ---------------- Recurring engine ----------------
  const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const toISO = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const addD = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d); };
  const ordinal = n => n === -1 ? 'last' : n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

  // Fill in the details a spoken schedule left implicit ("monthly" -> on this date's day)
  function normSched(s, startISO) {
    const d = parseISO(startISO);
    const r = { freq: s.freq };
    if (s.freq === 'monthly') {
      if (s.working) { r.working = true; r.nth = s.nth || 1; }
      else r.day = s.day != null && s.day !== 0 ? s.day : d.getDate();
    } else if (s.freq === 'weekly') r.weekday = s.weekday != null ? s.weekday : d.getDay();
    else if (s.freq === 'yearly') { r.month = s.month != null ? s.month : d.getMonth(); r.day = s.day || d.getDate(); }
    return r;
  }
  function occInMonth(r, y, m) {
    const dim = new Date(y, m + 1, 0).getDate();
    if (r.working) {
      const wd = [];
      for (let i = 1; i <= dim; i++) { const g = new Date(y, m, i).getDay(); if (g !== 0 && g !== 6) wd.push(i); }
      const day = r.nth === -1 ? wd[wd.length - 1] : wd[Math.min(r.nth, wd.length) - 1];
      return toISO(new Date(y, m, day));
    }
    return toISO(new Date(y, m, r.day === -1 ? dim : Math.min(r.day, dim)));
  }
  // first occurrence strictly after `after`
  function nextOcc(r, after) {
    const a = parseISO(after);
    if (r.freq === 'daily') return addD(after, 1);
    if (r.freq === 'weekly') { let d = addD(after, 1); while (parseISO(d).getDay() !== r.weekday) d = addD(d, 1); return d; }
    if (r.freq === 'yearly') {
      for (let y = a.getFullYear(); y < a.getFullYear() + 3; y++) {
        const dim = new Date(y, r.month + 1, 0).getDate();
        const c = toISO(new Date(y, r.month, Math.min(r.day, dim)));
        if (c > after) return c;
      }
    }
    for (let i = 0; i < 26; i++) {
      const c = occInMonth(r, a.getFullYear(), a.getMonth() + i);
      if (c > after) return c;
    }
    return null;
  }
  const firstOnOrAfter = (r, iso) => nextOcc(r, addD(iso, -1));
  function schedLabel(s, startISO) {
    const r = startISO ? normSched(s, startISO) : s;
    if (r.freq === 'daily') return 'Every day';
    if (r.freq === 'weekly') return r.weekday != null ? 'Every ' + WD[r.weekday] : 'Every week';
    if (r.freq === 'yearly') return r.month != null ? `Every year on ${r.day} ${MONTHS[r.month]}` : 'Every year';
    if (r.working) return `${ordinal(r.nth)[0].toUpperCase() + ordinal(r.nth).slice(1)} working day of every month`;
    if (r.day === -1) return 'Last day of every month';
    return r.day ? `Every month on the ${ordinal(r.day)}` : 'Every month';
  }
  function perMonth(r) { return r.freq === 'daily' ? 30 : r.freq === 'weekly' ? 52 / 12 : r.freq === 'yearly' ? 1 / 12 : 1; }

  function emitRule(rule, date) {
    if (String(rule.category).startsWith('pot:')) {
      const g = state.goals.find(x => x.id === rule.category.slice(4));
      if (g) g.entries.push({ id: uid(), date, amount: (rule.dir === 'in' ? -1 : 1) * rule.amount, note: rule.desc + ' (scheduled)', recurringId: rule.id });
      return;
    }
    const id = 'r-' + rule.id + '-' + date;
    if (state.txns.some(t => t.id === id)) return;
    state.txns.push({ id, date, amount: rule.amount, dir: rule.dir, desc: rule.desc, category: rule.category, method: rule.method || null, note: null, raw: null, source: 'auto', recurringId: rule.id, createdAt: Date.now() });
  }
  // Create every occurrence that has come due since the app was last opened.
  function runRecurring() {
    const today = todayISO();
    let made = 0;
    (state.recurring || []).forEach(r => {
      if (r.paused) return;
      let cur = r.lastRun ? nextOcc(r, r.lastRun) : r.start;
      let guard = 0;
      while (cur && cur <= today && guard++ < 400) { emitRule(r, cur); r.lastRun = cur; made++; cur = nextOcc(r, cur); }
    });
    if (made) { save(); toast(`Added ${made} scheduled entr${made > 1 ? 'ies' : 'y'}`); }
    return made;
  }
  function ruleNext(r) { return r.paused ? null : r.lastRun ? nextOcc(r, r.lastRun) : r.start; }
  // Build a rule from a schedule; if the first date is today or earlier, log it now.
  function createRule(sched, base) {
    const r = Object.assign({ id: uid(), paused: false, createdAt: Date.now() }, normSched(sched, base.date), {
      desc: base.desc, amount: base.amount, dir: base.dir, category: base.category, method: base.method || null, start: base.date, lastRun: null });
    state.recurring.push(r);
    return r;
  }
  function repeatOptions(sched, dateISO) {
    const d = parseISO(dateISO || todayISO());
    const presets = [null, { freq: 'daily' }, { freq: 'weekly', weekday: d.getDay() }, { freq: 'monthly', day: d.getDate() },
      { freq: 'monthly', working: true, nth: 1 }, { freq: 'monthly', working: true, nth: -1 }, { freq: 'monthly', day: -1 }, { freq: 'yearly', month: d.getMonth(), day: d.getDate() }];
    const cur = sched ? JSON.stringify(normSched(sched, dateISO || todayISO())) : 'null';
    const keys = presets.map(p => p ? JSON.stringify(normSched(p, dateISO || todayISO())) : 'null');
    if (!keys.includes(cur)) { presets.push(normSched(sched, dateISO)); keys.push(cur); }
    return presets.map((p, i) => `<option value='${esc(keys[i])}'${keys[i] === cur ? ' selected' : ''}>${p ? '🔁 ' + esc(schedLabel(p, dateISO || todayISO())) : 'Doesn’t repeat'}</option>`).join('');
  }
  const readSched = v => { try { return JSON.parse(v); } catch (e) { return null; } };

  // ---------------- Navigation ----------------
  const VIEWS = ['home', 'activity', 'add', 'goals', 'import', 'ask', 'prefs'];
  function go(v) {
    if (!VIEWS.includes(v)) v = 'home';
    ui.view = v;
    $$('.view').forEach(el => el.classList.toggle('active', el.id === 'view-' + v));
    $$('#tabbar button, #deskNav button').forEach(b => b.classList.toggle('active', b.dataset.go === v));
    if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
    render();
    window.scrollTo({ top: 0 });
  }
  function render() {
    ({ home: renderHome, activity: renderActivity, goals: renderGoals, prefs: renderSettings, add: () => {}, import: () => {}, ask: () => window.SWAI && SWAI.render() })[ui.view]();
  }

  // ---------------- Home ----------------
  let donutChart, trendChart;
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

  function renderHome() {
    const m = ui.month;
    $('#monthLabel').textContent = monthLabel(m, true);
    const t = monthTotals(m), prev = monthTotals(shiftMonth(m, -1));
    $('#heroSpent').textContent = fmtR(t.spent);
    if (prev.spent > 0 && t.spent > 0) {
      const pct = Math.round((t.spent - prev.spent) / prev.spent * 100);
      $('#heroDelta').textContent = `${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}% vs ${monthLabel(shiftMonth(m, -1))} (${fmt(prev.spent)})`;
    } else $('#heroDelta').textContent = t.spent ? '' : prev.spent ? `Nothing logged yet · ${monthLabel(shiftMonth(m, -1))} was ${fmtR(prev.spent)}` : 'Nothing logged yet this month';
    if (!state.txns.length && !state.goals.length) {
      $('#heroDelta').innerHTML = 'Welcome! Tap the mic to log your first expense — or <button class="link" id="tryDemo" style="color:inherit;text-decoration:underline">load sample data</button> to look around.';
      $('#tryDemo').onclick = () => { demo(); save(); ui.month = demoMonth(); go('home'); };
    }
    $('#statIn').textContent = fmtR(t.income);
    $('#statSaved').textContent = fmtR(t.saved);
    const left = t.income - t.spent - t.saved;
    $('#statLeft').textContent = t.income ? (left < 0 ? '−' : '') + fmtR(left) : '—';

    // categories
    const rows = Object.entries(t.byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const total = rows.reduce((s, r) => s + r[1], 0) || 1;
    $('#catList').innerHTML = rows.length ? rows.map(([id, v]) => {
      const c = cat(id);
      return `<li data-cat="${id}">${catIcon(c)}<span>${esc(c.name)}</span><span class="amt">${fmt(v)}<span class="pct">${Math.round(v / total * 100)}%</span></span><div class="bar"><i style="width:${v / rows[0][1] * 100}%;background:${c.color}"></i></div></li>`;
    }).join('') : `<div class="empty"><b>No spending in ${monthLabel(m)}</b>Tap the mic below to add expenses, or import a statement.</div>`;
    $$('#catList li').forEach(li => li.onclick = () => { $('#fCat').value = li.dataset.cat; $('#fMonth').value = m; go('activity'); });

    $('.donut-wrap').hidden = !rows.length;
    $('#donutCenter').innerHTML = rows.length ? `<div><b>${rows.length}</b>categories</div>` : '';
    if (window.Chart) {
      const data = { labels: rows.map(r => cat(r[0]).name), datasets: [{ data: rows.map(r => Math.round(r[1])), backgroundColor: rows.map(r => cat(r[0]).color), borderWidth: 2, borderColor: cssVar('--card'), hoverOffset: 6 }] };
      if (donutChart) { donutChart.data = data; donutChart.update(); }
      else donutChart = new Chart($('#donut'), { type: 'doughnut', data, options: { cutout: '68%', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ' ' + c.label + ': ' + fmt(c.raw) } } } } });

      const months = [...Array(6)].map((_, i) => shiftMonth(m, i - 5));
      const vals = months.map(x => Math.round(monthTotals(x).spent));
      const td = { labels: months.map(x => monthLabel(x).split(' ')[0]), datasets: [{ data: vals, backgroundColor: months.map(x => x === m ? cssVar('--accent') : cssVar('--accent') + '55'), borderRadius: 8, maxBarThickness: 38 }] };
      $('.bar-wrap').hidden = !vals.some(Boolean);
      if (trendChart) { trendChart.data = td; trendChart.update(); }
      else trendChart = new Chart($('#trend'), { type: 'bar', data: td, options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ' ' + fmt(c.raw) } } }, scales: { x: { grid: { display: false }, ticks: { color: cssVar('--muted') } }, y: { grid: { color: cssVar('--line') }, border: { display: false }, ticks: { color: cssVar('--muted'), callback: v => v >= 100000 ? (v / 100000).toFixed(1) + 'L' : v >= 1000 ? Math.round(v / 1000) + 'k' : v } } } } });
    }
    const recent = sortedTxns().slice(0, 6);
    $('#recentList').innerHTML = recent.length ? recent.map(txnRow).join('') : '<div class="empty">No transactions yet.</div>';
    bindTxnRows($('#recentList'));
  }

  function sortedTxns() { return state.txns.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0)); }
  function txnRow(t) {
    const c = cat(t.category);
    const cls = c.kind === 'transfer' ? 'neutral' : t.dir === 'in' ? 'in' : '';
    const sub = [t.recurringId ? '🔁 ' + c.name : c.name, t.method, ui.view === 'home' ? prettyDate(t.date) : null].filter(Boolean).join(' · ');
    return `<li class="txn" data-id="${t.id}">${catIcon(c)}<div style="min-width:0"><div class="t1">${esc(t.desc)}</div><div class="t2">${esc(sub)}</div></div><div class="amt ${cls}">${t.dir === 'in' ? '+' : ''}${fmt(t.amount)}</div></li>`;
  }
  function bindTxnRows(root) { $$('.txn', root).forEach(el => el.onclick = () => editTxn(el.dataset.id)); }

  // ---------------- Activity ----------------
  function renderRecurring() {
    const box = $('#recurringCard');
    const rules = (state.recurring || []).slice().sort((a, b) => (ruleNext(a) || '9').localeCompare(ruleNext(b) || '9'));
    box.hidden = !rules.length;
    if (!rules.length) return;
    let outM = 0, inM = 0;
    rules.filter(r => !r.paused).forEach(r => { const v = r.amount * perMonth(r); r.dir === 'in' ? inM += v : outM += v; });
    $('#recurringSum').textContent = [outM ? fmtR(outM) + '/mo out' : '', inM ? fmtR(inM) + '/mo in' : ''].filter(Boolean).join(' · ');
    $('#recurringList').innerHTML = rules.map(r => {
      const pot = String(r.category).startsWith('pot:') && state.goals.find(g => g.id === r.category.slice(4));
      const c = pot ? { icon: GOAL_KINDS[pot.kind].icon, color: GOAL_KINDS[pot.kind].color, name: 'Pot · ' + pot.name } : cat(r.category);
      const nx = ruleNext(r);
      return `<li class="txn${r.paused ? ' paused' : ''}" data-rid="${r.id}">${catIcon(c)}<div style="min-width:0"><div class="t1">${esc(r.desc)}</div><div class="t2">${esc(schedLabel(r))} · ${r.paused ? 'Paused' : 'next ' + esc(prettyDate(nx))}</div></div><div class="amt ${r.dir === 'in' ? 'in' : ''}">${r.dir === 'in' ? '+' : ''}${fmt(r.amount)}</div></li>`;
    }).join('');
    $$('#recurringList [data-rid]').forEach(el => el.onclick = () => editRule(el.dataset.rid));
  }

  function editRule(id) {
    const r = state.recurring.find(x => x.id === id);
    if (!r) return;
    const past = state.txns.filter(t => t.recurringId === r.id).length;
    openModal(`
      <h3>Recurring entry</h3>
      <label>Description<input name="desc" value="${esc(r.desc)}" /></label>
      <div class="mrow"><label>Amount (₹)<input name="amount" type="number" inputmode="decimal" step="0.01" value="${r.amount}" /></label><label>Money<select name="dir"><option value="out"${r.dir === 'out' ? ' selected' : ''}>Out</option><option value="in"${r.dir === 'in' ? ' selected' : ''}>In</option></select></label></div>
      <label>Category<select name="category">${catOptions(r.category, true)}</select></label>
      <label>Repeats<select name="sched">${repeatOptions(r, r.lastRun || r.start).replace(/<option value='null'[^<]*<\/option>/, '')}</select></label>
      <div class="muted small">${past} logged so far${r.paused ? ' · paused' : ' · next on ' + esc(prettyDate(ruleNext(r)))}. Changes apply to future entries only.</div>
      <div class="m-actions"><button type="button" class="btn danger" data-a="del">Delete</button><div class="right"><button type="button" class="btn ghost" data-a="pause">${r.paused ? 'Resume' : 'Pause'}</button><button type="button" class="btn primary" data-a="save">Save</button></div></div>`, f => {
      $('[data-a=pause]', f).onclick = () => {
        r.paused = !r.paused;
        // resuming doesn't back-fill the paused period
        if (!r.paused) { r.lastRun = addD(todayISO(), -1) > (r.lastRun || '') ? addD(todayISO(), -1) : r.lastRun; }
        save(); closeModal(); runRecurring(); render();
      };
      $('[data-a=save]', f).onclick = () => {
        const amount = parseFloat(f.amount.value);
        if (!(amount > 0)) { f.amount.focus(); return; }
        const s = readSched(f.sched.value);
        Object.assign(r, { desc: f.desc.value.trim() || r.desc, amount, dir: f.dir.value, category: f.category.value });
        if (s) { ['day', 'nth', 'working', 'weekday', 'month'].forEach(k => delete r[k]); Object.assign(r, s); }
        save(); closeModal(); render();
      };
      $('[data-a=del]', f).onclick = async () => {
        closeModal();
        if (!(await confirmBox('Stop this recurring entry?', `No more “${esc(r.desc)}” entries will be added. The ${past} already logged stay in your history.`, 'Stop & delete', true))) return;
        state.recurring = state.recurring.filter(x => x !== r);
        state.txns.forEach(t => { if (t.recurringId === r.id) delete t.recurringId; });
        save(); render();
      };
    });
  }

  function renderActivity() {
    renderRecurring();
    const months = new Set(state.txns.map(t => monthOf(t.date)));
    months.add(monthOf(todayISO()));
    const cur = $('#fMonth').value;
    $('#fMonth').innerHTML = `<option value="">All time</option>` + [...months].sort().reverse().map(m => `<option value="${m}">${monthLabel(m, true)}</option>`).join('');
    $('#fMonth').value = cur !== undefined && (cur === '' || months.has(cur)) ? cur : ui.month;
    if (!$('#fMonth').dataset.init) { $('#fMonth').value = ui.month; $('#fMonth').dataset.init = 1; }
    const cc = $('#fCat').value;
    $('#fCat').innerHTML = '<option value="">All categories</option>' + catOptions(null, false);
    $('#fCat').value = cc;

    const q = $('#search').value.trim().toLowerCase();
    const fm = $('#fMonth').value, fc = $('#fCat').value, fd = $('#fDir').value;
    const list = sortedTxns().filter(t => (!fm || monthOf(t.date) === fm) && (!fc || t.category === fc) && (!fd || t.dir === fd) &&
      (!q || (t.desc + ' ' + cat(t.category).name + ' ' + (t.raw || '') + ' ' + (t.note || '') + ' ' + t.amount).toLowerCase().includes(q)));
    if (!list.length) { $('#activityList').innerHTML = `<div class="empty"><b>Nothing here</b>Try a different month or filter.</div>`; return; }
    let html = '', day = null, buf = [], dayOut = 0;
    const flush = () => { if (day) html += `<div class="day-head"><span>${prettyDate(day)}</span><span>${dayOut ? fmt(dayOut) : ''}</span></div><ul class="txn-list">${buf.join('')}</ul>`; };
    for (const t of list) {
      if (t.date !== day) { flush(); day = t.date; buf = []; dayOut = 0; }
      buf.push(txnRow(t));
      if (t.dir === 'out' && cat(t.category).kind === 'expense') dayOut += t.amount;
    }
    flush();
    const tot = list.reduce((s, t) => s + (cat(t.category).kind === 'expense' ? (t.dir === 'out' ? t.amount : -t.amount) : 0), 0);
    $('#activityList').innerHTML = `<div class="muted small" style="margin-bottom:6px">${list.length} transactions · ${fmt(tot)} spent</div>` + html;
    bindTxnRows($('#activityList'));
  }

  // ---------------- Modal helpers ----------------
  const modal = $('#modal'), mform = $('#modalForm');
  function openModal(html, bind) { mform.innerHTML = html; modal.showModal(); bind && bind(mform); const f = $('input,select', mform); if (f && window.innerWidth > 700) f.focus(); }
  function closeModal() { modal.close(); }
  modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
  function confirmBox(title, msg, okLabel, danger) {
    return new Promise(res => {
      openModal(`<h3>${esc(title)}</h3><p class="muted" style="margin:0">${msg}</p><div class="m-actions"><div class="right"><button type="button" class="btn ghost" data-a="no">Cancel</button><button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-a="yes">${esc(okLabel || 'OK')}</button></div></div>`, f => {
        $('[data-a=no]', f).onclick = () => { closeModal(); res(false); };
        $('[data-a=yes]', f).onclick = () => { closeModal(); res(true); };
      });
    });
  }

  let toastTimer;
  let toast = function (msg, action, fn, ms) {
    const el = $('#toast');
    el.innerHTML = `<span>${msg}</span>` + (action ? `<button>${esc(action)}</button>` : '');
    el.hidden = false;
    if (action) $('button', el).onclick = () => { el.hidden = true; fn(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms || (action ? 7000 : 3000));
  };

  // ---------------- Edit transaction ----------------
  function merchantKey(desc) {
    return String(desc || '').toLowerCase().replace(/[^a-z&' ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(w => w.length > 1).slice(0, 2).join(' ');
  }
  function editTxn(id) {
    const t = state.txns.find(x => x.id === id);
    if (!t) return;
    let dir = t.dir;
    openModal(`
      <h3>Edit transaction</h3>
      <label>Description<input name="desc" value="${esc(t.desc)}" /></label>
      ${t.raw && t.raw !== t.desc ? `<div class="muted small" style="margin-top:-6px">${esc(t.raw)}</div>` : ''}
      <div class="seg"><button type="button" data-dir="out">Money out</button><button type="button" data-dir="in">Money in</button></div>
      <div class="mrow"><label>Amount (₹)<input name="amount" type="number" inputmode="decimal" step="0.01" value="${t.amount}" /></label><label>Date<input name="date" type="date" value="${t.date}" /></label></div>
      <label>Category<select name="category">${catOptions(t.category)}</select></label>
      <div class="mrow"><label>Paid via<input name="method" value="${esc(t.method || '')}" placeholder="UPI, card, cash…" /></label><label>Note<input name="note" value="${esc(t.note || '')}" /></label></div>
      ${t.recurringId && state.recurring.some(r => r.id === t.recurringId) ? `<div class="muted small">🔁 Part of a recurring entry (${esc(schedLabel(state.recurring.find(r => r.id === t.recurringId)))}). <button type="button" class="link" data-a="rule">Manage</button></div>` : `<label>Repeat<select name="sched">${repeatOptions(null, t.date)}</select></label>`}
      <div class="m-actions"><button type="button" class="btn danger" data-a="del">Delete</button><div class="right"><button type="button" class="btn ghost" data-a="cancel">Cancel</button><button type="button" class="btn primary" data-a="save">Save</button></div></div>`, f => {
      const seg = () => $$('.seg button', f).forEach(b => b.classList.toggle('on', b.dataset.dir === dir));
      seg();
      $$('.seg button', f).forEach(b => b.onclick = () => { dir = b.dataset.dir; seg(); });
      $('[data-a=cancel]', f).onclick = closeModal;
      const mr = $('[data-a=rule]', f); if (mr) mr.onclick = () => { closeModal(); editRule(t.recurringId); };
      $('[data-a=del]', f).onclick = () => {
        const idx = state.txns.indexOf(t);
        state.txns.splice(idx, 1); save(); closeModal(); render();
        toast('Deleted', 'Undo', () => { state.txns.splice(idx, 0, t); save(); render(); });
      };
      $('[data-a=save]', f).onclick = () => {
        const amount = parseFloat(f.amount.value);
        if (!(amount > 0)) { f.amount.focus(); return; }
        const oldCat = t.category;
        Object.assign(t, { desc: f.desc.value.trim() || 'Expense', amount, date: f.date.value || t.date, category: f.category.value, method: f.method.value.trim() || null, note: f.note.value.trim() || null, dir });
        const s = f.sched && readSched(f.sched.value);
        if (s) {
          const r = createRule(s, t); r.lastRun = t.date; t.recurringId = r.id;
          runRecurring();
          toast(`Set to repeat: ${esc(schedLabel(r))}. Next on ${esc(prettyDate(ruleNext(r)))}.`);
        }
        save(); closeModal(); render();
        if (oldCat !== t.category && !s) learn(t);
      };
    });
  }

  function learn(t) {
    const key = merchantKey(t.desc);
    if (key.length < 3) return;
    const existing = state.rules.find(r => r.match === key);
    if (existing) existing.category = t.category; else state.rules.push({ match: key, category: t.category });
    save();
    const similar = state.txns.filter(x => x !== t && x.category !== t.category && x.dir === t.dir && ((x.desc + ' ' + (x.raw || '')).toLowerCase().includes(key)));
    const msg = `Got it — “${esc(key)}” → ${esc(cat(t.category).name)} from now on.`;
    if (similar.length) toast(msg + ` ${similar.length} similar`, 'Update them', () => { similar.forEach(x => x.category = t.category); save(); render(); toast(`Updated ${similar.length}`); });
    else toast(msg);
  }

  // ---------------- Add: dictation ----------------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, listening = false, baseText = '', finalText = '';
  function setMic(on, msg) {
    listening = on;
    $('#micBtn').classList.toggle('listening', on);
    $('#micStatus').textContent = msg || (on ? 'Listening… tap again when done' : 'Tap to speak');
  }
  // One dictation service, routed to whichever input asked for it (Add screen or Ask chat).
  let dictBound = false, dictSink = null;
  function dictate(sink) {
    const d = caps.dictation;
    if (!dictBound) {
      dictBound = true;
      d.onPartial(e => dictSink && dictSink.partial && dictSink.partial(e.text || ''));
      d.onFinal(e => dictSink && dictSink.final && dictSink.final(e.text || ''));
      d.onState(e => dictSink && dictSink.state && dictSink.state(e.state, e.reason));
    }
    dictSink = sink;
    return d.start();   // called straight from the click: nothing awaited before it
  }
  function startClaudeDictation() {
    baseText = $('#dictText').value.trim(); finalText = '';
    const show = partial => { $('#dictText').value = [baseText, finalText, (partial || '').trim()].filter(Boolean).join(', '); };
    dictate({
      partial: show,
      final: text => { if (text.trim()) finalText += (finalText ? ', ' : '') + text.trim(); show(''); },
      state: st => {
        if (st === 'listening') setMic(true);
        else { const was = listening; setMic(false); if (was && $('#dictText').value.trim()) parseInput(); }
      },
    }).catch(e => setMic(false, e && e.code === 'not_granted' ? 'Mic permission declined — you can type instead.' : 'Couldn’t start the mic — try again.'));
  }
  function startListening() {
    if (caps.dictation) return startClaudeDictation();
    if (!SR) {
      $('#micStatus').innerHTML = 'Voice input isn’t supported in this browser — tap the box and use your keyboard’s 🎤 instead.';
      $('#dictText').focus();
      return;
    }
    rec = new SR();
    rec.lang = 'en-IN';
    rec.continuous = true;
    rec.interimResults = true;
    baseText = $('#dictText').value.trim();
    finalText = '';
    rec.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += (finalText ? ', ' : '') + r[0].transcript.trim();
        else interim += r[0].transcript;
      }
      $('#dictText').value = [baseText, finalText, interim.trim()].filter(Boolean).join(', ');
    };
    rec.onerror = e => {
      const m = { 'not-allowed': 'Microphone blocked — allow mic access in your browser settings.', 'no-speech': 'Didn’t catch anything. Try again?', 'network': 'Voice needs an internet connection.' }[e.error];
      setMic(false, m || 'Voice error: ' + e.error);
    };
    rec.onend = () => {
      const was = listening;
      setMic(false, $('#micStatus').textContent.startsWith('Listening') ? undefined : $('#micStatus').textContent);
      if (was && $('#dictText').value.trim()) parseInput();
    };
    try { rec.start(); setMic(true); } catch (e) { setMic(false, 'Could not start the mic'); }
  }
  $('#micBtn').onclick = () => {
    if (listening) { if (caps.dictation) caps.dictation.stop().catch(() => {}); else if (rec) rec.stop(); return; }
    startListening();
  };

  function matchGoal(text) {
    const t = text.toLowerCase();
    let best = null, score = 0;
    for (const g of state.goals) {
      const words = g.name.toLowerCase().split(/\W+/).filter(w => w.length > 2 && !['fund', 'the', 'for', 'pot', 'savings'].includes(w));
      let s = words.filter(w => t.includes(w)).length * 2;
      if (/vacation|trip|holiday|travel/.test(t) && g.kind === 'vacation') s += 1;
      if (/invest|sip|stock|mutual/.test(t) && g.kind === 'investment') s += 1;
      if (/emergency/.test(t) && g.kind === 'emergency') s += 1;
      if (s > score) { score = s; best = g; }
    }
    return best;
  }

  function parseInput() {
    const text = $('#dictText').value.trim();
    if (!text) { $('#dictText').focus(); return; }
    const items = Parser.parse(text);
    if (!items.length) { toast('Couldn’t find any amounts in that. Try “swiggy 450, auto 120”.'); return; }
    items.forEach(it => {
      it.id = uid();
      it.category = classify(it.desc + ' ' + it.raw, it.dir);
      if (it.schedule) {
        it.schedule = normSched(it.schedule, it.date);
        if (!it.dated) it.date = firstOnOrAfter(it.schedule, todayISO());
      }
      if (it.saving || /\b(pot|fund)\b/i.test(it.raw)) {
        const g = matchGoal(it.raw);
        if (g) { it.category = 'pot:' + g.id; it.desc = it.desc.replace(/^(put|set aside|saved?|moved?|transferred)\s+/i, '').replace(/^(into|in|to|towards)\s+/i, '') || g.name; }
      }
    });
    ui.preview = ui.preview.concat(items);
    renderPreview();
  }
  $('#parseBtn').onclick = parseInput;
  $('#dictText').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) parseInput(); });
  $('#clearDict').onclick = () => { $('#dictText').value = ''; $('#dictText').focus(); };
  $('#addBlank').onclick = () => { ui.preview.push({ id: uid(), amount: '', desc: '', date: todayISO(), dir: 'out', category: 'other', method: null, raw: '' }); renderPreview(); const r = $$('.prow input[data-f=desc]'); r[r.length - 1].focus(); };
  $('#discardPreview').onclick = () => { ui.preview = []; renderPreview(); };

  function renderPreview() {
    const card = $('#previewCard');
    card.hidden = !ui.preview.length;
    if (!ui.preview.length) return;
    const total = ui.preview.reduce((s, p) => s + (+p.amount || 0), 0);
    $('#previewCount').textContent = `${ui.preview.length} item${ui.preview.length > 1 ? 's' : ''} · ${fmt(total)}`;
    $('#previewList').innerHTML = ui.preview.map(p => `
      <div class="prow${String(p.category).startsWith('pot:') ? ' goal' : ''}" data-id="${p.id}">
        <input data-f="desc" value="${esc(p.desc)}" placeholder="What was it?" />
        <input data-f="amount" class="amt-in" type="number" inputmode="decimal" step="0.01" value="${p.amount}" placeholder="₹" />
        <div class="meta">
          <select data-f="category">${catOptions(p.category, true)}</select>
          <input data-f="date" type="date" value="${p.date}" />
          <select data-f="schedule" class="rep${p.schedule ? ' on' : ''}">${repeatOptions(p.schedule, p.date)}</select>
          <div style="display:flex;gap:4px"><button type="button" class="dirpill ${p.dir}" data-f="dir" title="Toggle money in / out">${p.dir === 'in' ? '+ In' : '− Out'}</button><button type="button" class="x" data-f="del" aria-label="Remove">×</button></div>
        </div>
        ${p.schedule ? `<div class="raw sched-note">🔁 ${p.date > todayISO() ? `Nothing logged yet — first entry on ${prettyDate(p.date)}, then ` : 'Logged now, then '}${esc(schedLabel(p.schedule, p.date).replace(/^Every/, 'every'))}, automatically.</div>` : ''}
        ${p.raw ? `<div class="raw">heard: “${esc(p.raw)}”${p.method ? ' · ' + esc(p.method) : ''}</div>` : ''}
      </div>`).join('');
    $$('.prow').forEach(row => {
      const p = ui.preview.find(x => x.id === row.dataset.id);
      $$('[data-f]', row).forEach(el => {
        const f = el.dataset.f;
        if (f === 'del') el.onclick = () => { ui.preview = ui.preview.filter(x => x !== p); renderPreview(); };
        else if (f === 'dir') el.onclick = () => { p.dir = p.dir === 'in' ? 'out' : 'in'; if (p.dir === 'in' && cat(p.category).kind === 'expense') p.category = classify(p.desc, 'in'); renderPreview(); };
        else if (f === 'schedule') el.onchange = () => { p.schedule = readSched(el.value); renderPreview(); };
        else if (f === 'date') el.onchange = () => { if (p.schedule && !p.schedule.working && p.schedule.freq !== 'daily') p.schedule = normSched({ freq: p.schedule.freq }, el.value); p.date = el.value; renderPreview(); };
        else el.oninput = el.onchange = () => {
          p[f] = f === 'amount' ? el.value : el.value;
          if (f === 'category') { p._userCat = true; row.classList.toggle('goal', el.value.startsWith('pot:')); }
          if (f === 'desc' && !p._userCat) { p.category = classify(p.desc + ' ' + (p.raw || ''), p.dir); $('[data-f=category]', row).value = p.category; }
          if (f === 'amount') { const t = ui.preview.reduce((s, q) => s + (+q.amount || 0), 0); $('#previewCount').textContent = `${ui.preview.length} items · ${fmt(t)}`; }
        };
      });
    });
  }

  $('#saveAll').onclick = () => {
    const valid = ui.preview.filter(p => +p.amount > 0);
    if (!valid.length) { toast('Add an amount first'); return; }
    const addedTx = [], addedPot = [], addedRules = [];
    const now = Date.now();
    valid.forEach((p, i) => {
      if (p.schedule) {
        const r = createRule(p.schedule, { date: p.date || todayISO(), desc: p.desc || 'Expense', amount: Math.round(+p.amount * 100) / 100, dir: p.dir, category: p.category, method: p.method });
        addedRules.push(r);
        return;
      }
      if (String(p.category).startsWith('pot:')) {
        const g = state.goals.find(x => x.id === p.category.slice(4));
        if (g) { const e = { id: uid(), date: p.date, amount: (p.dir === 'in' ? -1 : 1) * +p.amount, note: p.desc }; g.entries.push(e); addedPot.push([g, e]); }
        return;
      }
      const t = { id: uid(), date: p.date || todayISO(), amount: Math.round(+p.amount * 100) / 100, dir: p.dir, desc: p.desc || 'Expense', category: p.category, method: p.method || null, note: null, raw: p.raw || null, source: p.raw ? 'voice' : 'manual', createdAt: now + i };
      state.txns.push(t); addedTx.push(t);
      if (p._userCat && p.raw) { const k = merchantKey(t.desc); if (k.length >= 3 && classify(t.desc, t.dir) !== t.category) { const ex = state.rules.find(r => r.match === k); ex ? ex.category = t.category : state.rules.push({ match: k, category: t.category }); } }
    });
    const before = state.txns.length;
    if (addedRules.length) { const tmp = toast; toast = () => {}; runRecurring(); toast = tmp; }
    const ruleTx = state.txns.slice(before);
    save();
    ui.preview = []; renderPreview(); $('#dictText').value = '';
    const sum = valid.filter(p => !p.schedule || p.date <= todayISO()).reduce((s, p) => s + +p.amount, 0);
    const parts = [];
    if (addedTx.length) parts.push(`${addedTx.length} transaction${addedTx.length > 1 ? 's' : ''}`);
    if (addedPot.length) parts.push(`${addedPot.length} to pots`);
    if (addedRules.length) parts.push(`${addedRules.length} recurring`);
    toast(`Saved ${parts.join(' + ')}${sum ? ' · ' + fmt(sum) : ''}`, 'Undo', () => {
      state.txns = state.txns.filter(t => !addedTx.includes(t) && !ruleTx.includes(t));
      state.recurring = state.recurring.filter(r => !addedRules.includes(r));
      state.goals.forEach(g => { g.entries = g.entries.filter(e => !addedRules.some(r => r.id === e.recurringId)); });
      addedPot.forEach(([g, e]) => { g.entries = g.entries.filter(x => x !== e); });
      save(); render();
    });
    if (addedTx.length) ui.month = monthOf(addedTx[0].date);
  };

  // ---------------- Goals / pots ----------------
  function goalSaved(g) { return g.entries.reduce((s, e) => s + e.amount, 0); }
  function monthsBetween(a, b) { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); }

  function renderGoals() {
    const total = state.goals.reduce((s, g) => s + goalSaved(g), 0);
    $('#goalsTotal').textContent = fmt(total);
    const thisMonth = state.goals.reduce((s, g) => s + g.entries.filter(e => monthOf(e.date) === monthOf(todayISO())).reduce((a, e) => a + e.amount, 0), 0);
    $('#goalsSub').textContent = state.goals.length ? `${state.goals.length} pot${state.goals.length > 1 ? 's' : ''} · ${thisMonth >= 0 ? '+' : '−'}${fmt(thisMonth)} this month` : 'Create pots for investments, trips or anything you’re saving up for';
    if (!state.goals.length) {
      $('#goalsGrid').innerHTML = `<div class="card empty" style="grid-column:1/-1"><b>No pots yet</b>Make one for each thing you’re putting money towards — an investment kitty, a Bali trip, a new laptop.<br><br><button class="btn primary" id="emptyNewGoal">+ Create your first pot</button><br><br><span class="small">Tip: once a pot exists you can also say “put 5000 into Bali trip”.</span></div>`;
      $('#emptyNewGoal').onclick = () => editGoal();
      return;
    }
    $('#goalsGrid').innerHTML = state.goals.map(g => {
      const k = GOAL_KINDS[g.kind] || GOAL_KINDS.other;
      const saved = goalSaved(g);
      const pct = g.target ? Math.min(100, saved / g.target * 100) : 0;
      let foot = '';
      if (g.target) {
        const left = Math.max(0, g.target - saved);
        foot = `<span>${Math.round(pct)}% · ${left ? fmt(left) + ' to go' : 'Goal reached 🎉'}</span>`;
        if (g.targetDate && left) {
          const mLeft = monthsBetween(monthOf(todayISO()), monthOf(g.targetDate));
          foot += mLeft > 0 ? `<span>${fmt(Math.ceil(left / mLeft))}/month till ${monthLabel(monthOf(g.targetDate))}</span>` : `<span style="color:var(--warn)">Target date passed</span>`;
        }
      } else foot = `<span>No target — just stacking</span>`;
      const hist = g.entries.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
      return `<div class="card goal" data-id="${g.id}">
        <div class="goal-top"><span class="cat-ico" style="background:${k.color}22">${k.icon}</span><div><h3>${esc(g.name)}</h3><div class="kind">${k.label}</div></div><button class="icon-btn menu" data-a="edit" aria-label="Edit pot">⋯</button></div>
        <div class="goal-amt">${fmt(saved)}${g.target ? ` <small>of ${fmt(g.target)}</small>` : ''}</div>
        ${g.target ? `<div class="progress"><i style="width:${pct}%;background:${k.color}"></i></div>` : ''}
        <div class="goal-foot">${foot}</div>
        <div class="goal-actions"><button class="btn" data-a="add">+ Add money</button><button class="btn ghost" data-a="take">− Take out</button></div>
        ${hist.length ? `<ul class="goal-hist">${hist.map(e => `<li><span>${prettyDate(e.date)}${e.note ? ' · ' + esc(e.note) : ''}</span><b style="color:${e.amount < 0 ? 'var(--warn)' : 'inherit'}">${e.amount < 0 ? '−' : '+'}${fmt(e.amount)}</b></li>`).join('')}</ul>` : ''}
      </div>`;
    }).join('');
    $$('#goalsGrid .goal').forEach(el => {
      const g = state.goals.find(x => x.id === el.dataset.id);
      $('[data-a=edit]', el).onclick = () => editGoal(g);
      $('[data-a=add]', el).onclick = () => moveMoney(g, 1);
      $('[data-a=take]', el).onclick = () => moveMoney(g, -1);
    });
  }
  $('#newGoal').onclick = () => editGoal();

  function editGoal(g) {
    const isNew = !g;
    g = g || { id: uid(), name: '', kind: 'vacation', target: null, targetDate: null, entries: [], createdAt: Date.now() };
    openModal(`
      <h3>${isNew ? 'New pot' : 'Edit pot'}</h3>
      <label>Name<input name="name" value="${esc(g.name)}" placeholder="e.g. Bali trip, Index funds, New MacBook" /></label>
      <label>Type<select name="kind">${Object.entries(GOAL_KINDS).map(([k, v]) => `<option value="${k}"${g.kind === k ? ' selected' : ''}>${v.icon} ${v.label}</option>`).join('')}</select></label>
      <div class="mrow"><label>Target (₹, optional)<input name="target" type="number" inputmode="decimal" value="${g.target || ''}" /></label><label>Target date (optional)<input name="targetDate" type="date" value="${g.targetDate || ''}" /></label></div>
      ${isNew ? `<label>Already saved (₹)<input name="start" type="number" inputmode="decimal" placeholder="0" /></label>` : ''}
      <div class="m-actions">${isNew ? '' : '<button type="button" class="btn danger" data-a="del">Delete</button>'}<div class="right"><button type="button" class="btn ghost" data-a="cancel">Cancel</button><button type="button" class="btn primary" data-a="save">${isNew ? 'Create' : 'Save'}</button></div></div>`, f => {
      $('[data-a=cancel]', f).onclick = closeModal;
      const del = $('[data-a=del]', f);
      if (del) del.onclick = async () => {
        closeModal();
        if (await confirmBox('Delete this pot?', `“${esc(g.name)}” and its ${g.entries.length} entries will be removed. Your transactions aren’t affected.`, 'Delete', true)) {
          state.goals = state.goals.filter(x => x !== g); save(); render();
        }
      };
      $('[data-a=save]', f).onclick = () => {
        const name = f.name.value.trim();
        if (!name) { f.name.focus(); return; }
        g.name = name; g.kind = f.kind.value; g.target = parseFloat(f.target.value) || null; g.targetDate = f.targetDate.value || null;
        if (isNew) { const s = parseFloat(f.start.value); if (s > 0) g.entries.push({ id: uid(), date: todayISO(), amount: s, note: 'Starting balance' }); state.goals.push(g); }
        save(); closeModal(); render();
      };
    });
  }

  function moveMoney(g, sign) {
    openModal(`
      <h3>${sign > 0 ? 'Add to' : 'Take out of'} ${esc(g.name)}</h3>
      <div class="mrow"><label>Amount (₹)<input name="amount" type="number" inputmode="decimal" /></label><label>Date<input name="date" type="date" value="${todayISO()}" /></label></div>
      <label>Note (optional)<input name="note" placeholder="${sign > 0 ? 'e.g. Dec salary' : 'e.g. Booked flights'}" /></label>
      <div class="m-actions"><div class="right"><button type="button" class="btn ghost" data-a="cancel">Cancel</button><button type="button" class="btn primary" data-a="save">${sign > 0 ? 'Add' : 'Take out'}</button></div></div>`, f => {
      $('[data-a=cancel]', f).onclick = closeModal;
      $('[data-a=save]', f).onclick = () => {
        const a = parseFloat(f.amount.value);
        if (!(a > 0)) { f.amount.focus(); return; }
        g.entries.push({ id: uid(), date: f.date.value || todayISO(), amount: sign * a, note: f.note.value.trim() || null });
        save(); closeModal(); render();
      };
    });
  }

  // ---------------- Import ----------------
  const drop = $('#dropZone');
  ['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => handleFiles([...e.dataTransfer.files]));
  $('#fileInput').onchange = e => { handleFiles([...e.target.files]); e.target.value = ''; };

  let pwQueue = [];
  async function handleFiles(files) {
    if (!files.length) return;
    if (!ui.imp) ui.imp = { files: [] };
    for (const file of files) await readFile(file);
    buildReview();
  }
  async function readFile(file, password) {
    const name = file.name.toLowerCase();
    try {
      if (name.endsWith('.pdf') && !window.pdfjsLib) throw new Error('PDF reader still loading — try again in a second.');
      if (window.pdfjsLib && !pdfjsLib.GlobalWorkerOptions.workerSrc) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
      const res = await Statement.parseFile(file, { password });
      res.name = file.name;
      ui.imp.files = ui.imp.files.filter(f => f.name !== file.name).concat(res);
      if (!res.txns.length) toast(res.kind === 'pdf' ? `Couldn’t find transactions in ${esc(file.name)}. If it’s a scanned PDF, try the CSV/Excel download from your bank instead.` : `Couldn’t spot transactions in ${esc(file.name)} — set the columns below.`, null, null, 8000);
    } catch (err) {
      if (err && err.name === 'PasswordException') {
        pwQueue.push(file);
        $('#pwRow').hidden = false;
        $('#pwMsg').textContent = (err.code === 2 ? 'Wrong password for ' : '') + `“${file.name}” is password-protected` + (err.code === 2 ? ' — try again.' : '. Banks usually use DOB / customer ID.');
        $('#pwInput').value = ''; $('#pwInput').focus();
      } else {
        toast(`Couldn’t read ${esc(file.name)}: ${esc(err.message || err)}`, null, null, 8000);
        console.error(err);
      }
    }
  }
  $('#pwGo').onclick = async () => {
    const file = pwQueue.shift();
    if (!file) { $('#pwRow').hidden = true; return; }
    $('#pwRow').hidden = true;
    await readFile(file, $('#pwInput').value);
    if (!pwQueue.length && $('#pwRow').hidden) buildReview();
    else if (pwQueue.length && $('#pwRow').hidden) { const f = pwQueue.shift(); await readFile(f); buildReview(); }
  };
  $('#pwInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('#pwGo').click(); });

  function renderMapping() {
    const tables = (ui.imp ? ui.imp.files : []).filter(f => f.kind === 'table');
    $('#mapCard').hidden = !tables.length;
    if (!tables.length) return;
    const fields = [['date', 'Date'], ['desc', 'Description'], ['debit', 'Money out'], ['credit', 'Money in'], ['amount', 'Amount (single column)'], ['type', 'Dr/Cr column'], ['category', 'Category']];
    const failed = tables.some(t => !t.det || !t.txns.length);
    $('#mapDetails').open = failed;
    $('#mapSummary').textContent = failed ? 'Couldn’t work out the columns — please set them' : `Columns auto-detected (${tables.map(t => t.name).join(', ')}) — tap to adjust`;
    $('#mapGrid').innerHTML = tables.map((t, ti) => {
      if (!t.det) {
        const width = Math.max(...t.rows.slice(0, 30).map(r => r.length));
        t.det = { headerRow: 0, headers: (t.rows[0] || []).map(String), map: { date: -1, desc: -1, debit: -1, credit: -1, amount: -1, type: -1, category: -1 } };
        t.det.headers.length = width;
      }
      const hdrs = t.det.headers;
      return `<div style="grid-column:1/-1;font-weight:600;font-size:13px;margin-top:6px">${esc(t.name)}</div>
        <label>Header row<input type="number" min="1" data-t="${ti}" data-k="headerRow" value="${t.det.headerRow + 1}" /></label>` +
        fields.map(([k, l]) => `<label>${l}<select data-t="${ti}" data-k="${k}"><option value="-1">—</option>${[...hdrs].map((h, i) => `<option value="${i}"${t.det.map[k] === i ? ' selected' : ''}>${esc(h || 'Column ' + (i + 1))}</option>`).join('')}</select></label>`).join('');
    }).join('');
    $$('#mapGrid [data-k]').forEach(el => el.onchange = () => {
      const t = tables[+el.dataset.t];
      if (el.dataset.k === 'headerRow') { t.det.headerRow = Math.max(0, +el.value - 1); t.det.headers = (t.rows[t.det.headerRow] || []).map(x => String(x)); }
      else t.det.map[el.dataset.k] = +el.value;
      t.txns = Statement.rowsToTxns(t.rows, t.det);
      buildReview();
    });
  }

  function buildReview() {
    if (!ui.imp || !ui.imp.files.length) return;
    renderMapping();
    const existing = new Set(state.txns.map(t => [t.date, t.amount, t.dir, (t.raw || t.desc).toLowerCase()].join('|')));
    const existingLoose = new Map();
    state.txns.forEach(t => { const k = [t.date, t.amount, t.dir].join('|'); existingLoose.set(k, (existingLoose.get(k) || 0) + 1); });
    const items = [];
    const nameToId = {};
    allCats().forEach(c => { nameToId[c.name.toLowerCase()] = c.id; nameToId[c.id] = c.id; });
    ui.imp.files.forEach(f => f.txns.forEach(t => {
      const clean = Statement.cleanNarration(t.desc);
      let category = t.categoryName && nameToId[t.categoryName.toLowerCase()];
      if (!category && t.categoryName) category = classify(t.categoryName, t.dir);
      if (!category) category = classify(t.desc + ' ' + clean, t.dir);
      const dup = existing.has([t.date, t.amount, t.dir, t.desc.toLowerCase()].join('|')) || existing.has([t.date, t.amount, t.dir, clean.toLowerCase()].join('|')) ||
        (existingLoose.get([t.date, t.amount, t.dir].join('|')) && state.txns.some(x => x.date === t.date && x.amount === t.amount && x.source === 'import'));
      items.push({ id: uid(), date: t.date, raw: t.desc, desc: clean, amount: t.amount, dir: t.dir, category, dup, sel: !dup, file: f.name });
    }));
    items.sort((a, b) => b.date.localeCompare(a.date));
    ui.imp.items = items;
    renderReview();
  }

  function renderReview() {
    const items = ui.imp ? ui.imp.items || [] : [];
    $('#reviewCard').hidden = !items.length;
    if (!items.length) return;
    const inc = $('#incCredits').checked;
    const shown = items.filter(i => inc || i.dir === 'out');
    const dups = items.filter(i => i.dup).length;
    $('#dupNote').textContent = dups ? `${dups} look like they’re already in — unticked.` : '';
    $('#reviewBody').innerHTML = shown.map(i => `<tr data-id="${i.id}" class="${i.dup ? 'dup' : ''}">
      <td><input type="checkbox" ${i.sel ? 'checked' : ''} data-f="sel" /></td>
      <td class="dt" style="white-space:nowrap">${i.date.slice(8)} ${MONTHS[+i.date.slice(5, 7) - 1]}</td>
      <td class="desc"><input data-f="desc" value="${esc(i.desc)}" /><div class="rawd" title="${esc(i.raw)}">${esc(i.raw)}</div></td>
      <td class="cs"><select data-f="category">${catOptions(i.category)}</select></td>
      <td class="num ${i.dir === 'in' ? 'amt-in-c' : ''}">${i.dir === 'in' ? '+' : ''}${fmt(i.amount)}</td></tr>`).join('');
    updateReviewCount();
    $$('#reviewBody tr').forEach(tr => {
      const i = items.find(x => x.id === tr.dataset.id);
      $('[data-f=sel]', tr).onchange = e => { i.sel = e.target.checked; updateReviewCount(); };
      $('[data-f=desc]', tr).oninput = e => { i.desc = e.target.value; };
      $('[data-f=category]', tr).onchange = e => {
        i.category = e.target.value;
        // apply same choice to other rows from the same merchant
        const key = merchantKey(i.desc);
        if (key.length >= 3) {
          let n = 0;
          items.forEach(x => { if (x !== i && x.dir === i.dir && merchantKey(x.desc) === key && x.category !== i.category) { x.category = i.category; n++; } });
          const ex = state.rules.find(r => r.match === key); ex ? ex.category = i.category : state.rules.push({ match: key, category: i.category }); save();
          if (n) { renderReview(); toast(`Also set ${n} other “${esc(i.desc)}” rows`); }
        }
      };
    });
  }
  function updateReviewCount() {
    const inc = $('#incCredits').checked;
    const sel = (ui.imp.items || []).filter(i => i.sel && (inc || i.dir === 'out'));
    const out = sel.filter(i => i.dir === 'out').reduce((s, i) => s + i.amount, 0);
    $('#reviewCount').textContent = `· ${sel.length} selected · ${fmt(out)} out`;
    $('#doImport').textContent = `Import ${sel.length}`;
  }
  $('#incCredits').onchange = renderReview;
  $('#selAll').onclick = () => { ui.imp.items.forEach(i => i.sel = true); renderReview(); };
  $('#selNone').onclick = () => { ui.imp.items.forEach(i => i.sel = false); renderReview(); };
  $('#cancelImport').onclick = () => { ui.imp = null; $('#reviewCard').hidden = true; $('#mapCard').hidden = true; };
  $('#doImport').onclick = () => {
    const inc = $('#incCredits').checked;
    const sel = ui.imp.items.filter(i => i.sel && (inc || i.dir === 'out'));
    if (!sel.length) { toast('Nothing selected'); return; }
    const now = Date.now();
    const added = sel.map((i, n) => ({ id: uid(), date: i.date, amount: i.amount, dir: i.dir, desc: i.desc || 'Transaction', category: i.category, method: null, note: null, raw: i.raw, source: 'import', createdAt: now + n }));
    state.txns.push(...added); save();
    ui.imp = null; $('#reviewCard').hidden = true; $('#mapCard').hidden = true;
    ui.month = added.map(a => monthOf(a.date)).sort().pop();
    toast(`Imported ${added.length} transactions`, 'Undo', () => { state.txns = state.txns.filter(t => !added.includes(t)); save(); render(); });
    go('home');
  };
  $('#dlTemplate').onclick = () => download('spendwise-template.csv', 'Date,Description,Amount,Type,Category\n' + todayISO() + ',Swiggy dinner,450,out,Dining & Food Delivery\n' + todayISO() + ',Uber to office,230,out,Transport & Fuel\n' + todayISO() + ',Salary,85000,in,Income\n', 'text/csv');

  // ---------------- Settings ----------------
  function renderSettings() {
    $('#dataNote').textContent = Sync.live ? 'Your data is saved privately to your Claude account and syncs between your phone and laptop (a copy also stays on this device for offline use). Backups are still handy.' : 'Data lives in this browser only. Back it up now and then, and use Restore to move it to another phone or laptop.';
    $('#installBox').hidden = !(window.claude && window.claude.use);
    $('#rulesList').innerHTML = state.rules.length ? state.rules.map((r, i) => `<li><span>“${esc(r.match)}” → ${cat(r.category).icon} ${esc(cat(r.category).name)}</span><button data-i="${i}" aria-label="Remove rule">×</button></li>`).join('') : '<li class="muted">No rules yet.</li>';
    $$('#rulesList button').forEach(b => b.onclick = () => { state.rules.splice(+b.dataset.i, 1); save(); renderSettings(); });
    $('#ruleCat').innerHTML = catOptions('dining');
    $('#catChips').innerHTML = allCats().map(c => `<span class="chip">${c.icon} ${esc(c.name)}${c.custom ? ` <button class="link" data-del="${c.id}" style="color:var(--muted)">×</button>` : ''}</span>`).join('');
    $$('#catChips [data-del]').forEach(b => b.onclick = async () => {
      if (!(await confirmBox('Remove category?', 'Transactions in it will move to “Other”.', 'Remove', true))) return;
      state.customCategories = state.customCategories.filter(c => c.id !== b.dataset.del);
      state.txns.forEach(t => { if (t.category === b.dataset.del) t.category = 'other'; });
      save(); renderSettings();
    });
  }
  $('#addRule').onclick = () => {
    const m = $('#ruleMatch').value.trim().toLowerCase();
    if (!m) return;
    state.rules.push({ match: m, category: $('#ruleCat').value }); save(); $('#ruleMatch').value = ''; renderSettings();
    const n = state.txns.filter(t => (t.desc + ' ' + (t.raw || '')).toLowerCase().includes(m) && t.category !== $('#ruleCat').value);
    if (n.length) toast(`${n.length} existing transactions match`, 'Recategorise', () => { n.forEach(t => t.category = state.rules[state.rules.length - 1].category); save(); toast('Done'); });
  };
  const PALETTE = ['#9b59b6', '#e67e22', '#1abc9c', '#e84393', '#6c5ce7', '#00b894', '#fd79a8', '#0984e3'];
  $('#addCat').onclick = () => {
    const name = $('#newCatName').value.trim();
    if (!name) { $('#newCatName').focus(); return; }
    const id = 'c_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + uid().slice(0, 3);
    state.customCategories.push({ id, name, icon: $('#newCatIcon').value.trim() || '🏷️', color: PALETTE[state.customCategories.length % PALETTE.length], kind: 'expense', custom: true, kw: $('#newCatKw').value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean) });
    save(); ['#newCatName', '#newCatIcon', '#newCatKw'].forEach(s => $(s).value = ''); renderSettings(); toast(`Added “${esc(name)}”`);
  };
  function download(name, content, type) {
    if (caps.downloads) {
      caps.downloads.save({ filename: name, data: content }).then(() => toast('Saved ' + esc(name))).catch(e => { if (!e || e.code !== 'declined') toast('Couldn’t save the file' + (e && e.message ? ': ' + esc(e.message) : '')); });
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  $('#exportJson').onclick = () => download(`spendwise-backup-${todayISO()}.json`, JSON.stringify(state, null, 1), 'application/json');
  $('#exportCsv').onclick = () => {
    const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
    const rows = [['Date', 'Description', 'Amount', 'Type', 'Category', 'Paid via', 'Note', 'Original text']].concat(sortedTxns().map(t => [t.date, t.desc, t.amount, t.dir, cat(t.category).name, t.method, t.note, t.raw]));
    download(`spendwise-${todayISO()}.csv`, rows.map(r => r.map(q).join(',')).join('\n'), 'text/csv');
  };
  $('#importJson').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !Array.isArray(data.txns)) throw new Error('Not a Spendwise backup');
      if (!(await confirmBox('Restore backup?', `This replaces what’s here with ${data.txns.length} transactions and ${(data.goals || []).length} pots from the backup.`, 'Restore'))) return;
      state = Object.assign(blank(), data); save(); toast('Backup restored'); go('home');
    } catch (err) { toast('Couldn’t read that file: ' + esc(err.message)); }
  };
  $('#wipe').onclick = async () => {
    if (!(await confirmBox('Delete everything?', 'All transactions, pots and rules on this device will be erased. Download a backup first if you might want them.', 'Delete all', true))) return;
    state = blank(); save(); toast('All data deleted'); go('home');
  };
  $('#loadDemo').onclick = async () => {
    if (state.txns.length && !(await confirmBox('Add sample data?', 'Sample transactions and pots will be added alongside your own. You can delete them later.', 'Add samples'))) return;
    demo(); save(); ui.month = demoMonth(); toast('Sample data added'); go('home');
  };

  function demoMonth() { const d = new Date(); return d.getDate() < 8 ? shiftMonth(monthOf(todayISO()), -1) : monthOf(todayISO()); }
  function demo() {
    const d = (offset) => { const x = new Date(); x.setDate(x.getDate() - offset); return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()); };
    const lines = [
      [1, 'Swiggy', 486, 'dining'], [1, 'Uber', 238, 'transport'], [2, 'Blinkit groceries', 1124, 'groceries'], [3, 'Cricket coaching', 1500, 'sports'], [3, 'Third Wave Coffee', 360, 'dining'],
      [4, 'Netflix', 649, 'subscriptions'], [5, 'PVR movie', 780, 'entertainment'], [6, 'Rapido', 96, 'transport'], [7, 'Rent', 24000, 'housing'], [7, 'BESCOM electricity', 1320, 'utilities'],
      [8, 'Myntra shoes', 3299, 'shopping'], [9, 'Apollo pharmacy', 412, 'health'], [10, 'Haircut', 350, 'personal'], [11, 'Zomato', 612, 'dining'], [12, 'Petrol', 1500, 'transport'],
      [13, 'Badminton court', 400, 'sports'], [14, 'Spotify', 119, 'subscriptions'], [16, 'Bigbasket', 2210, 'groceries'], [18, 'Dinner at Toit', 2450, 'dining'], [20, 'Airtel recharge', 349, 'utilities'],
      [24, 'Swiggy', 390, 'dining'], [26, 'Amazon', 1899, 'shopping'], [30, 'Rent', 24000, 'housing'], [31, 'Cult.fit', 2499, 'sports'], [33, 'Zepto', 840, 'groceries'], [35, 'Bookmyshow concert', 2500, 'entertainment'],
      [38, 'Uber', 410, 'transport'], [40, 'Meghana Biryani', 720, 'dining'], [45, 'Flight to Goa', 6800, 'travel'], [52, 'Blinkit', 960, 'groceries'], [60, 'Rent', 24000, 'housing'], [62, 'Swiggy', 520, 'dining'],
    ];
    const now = Date.now();
    lines.forEach(([o, desc, amount, category], i) => state.txns.push({ id: uid(), date: d(o), amount, dir: 'out', desc, category, method: null, note: null, raw: null, source: 'demo', createdAt: now + i }));
    [2, 32, 62].forEach((o, i) => state.txns.push({ id: uid(), date: d(o), amount: 85000, dir: 'in', desc: 'Salary', category: 'income', source: 'demo', createdAt: now + 100 + i }));
    state.txns.push({ id: uid(), date: d(5), amount: 10000, dir: 'out', desc: 'Index fund SIP', category: 'investments', source: 'demo', createdAt: now + 200 });
    const g = (name, kind, target, months, entries) => {
      const td = new Date(); td.setMonth(td.getMonth() + months);
      state.goals.push({ id: uid(), name, kind, target, targetDate: target ? td.getFullYear() + '-' + pad(td.getMonth() + 1) + '-01' : null, createdAt: now, entries: entries.map(([o, a, n]) => ({ id: uid(), date: d(o), amount: a, note: n })) });
    };
    state.recurring.push(Object.assign({ id: uid(), paused: false, desc: 'Salary', amount: 85000, dir: 'in', category: 'income', method: null, start: d(2), lastRun: d(2) }, { freq: 'monthly', working: true, nth: 1 }));
    state.recurring.push(Object.assign({ id: uid(), paused: false, desc: 'Netflix', amount: 649, dir: 'out', category: 'subscriptions', method: 'Card', start: d(4), lastRun: d(4) }, normSched({ freq: 'monthly' }, d(4))));
    g('Bali trip', 'vacation', 120000, 6, [[60, 20000, 'Starting balance'], [30, 15000, 'Nov salary'], [2, 15000, 'Dec salary']]);
    g('Long-term investing', 'investment', null, 0, [[60, 50000, 'Starting balance'], [2, 10000, null]]);
    g('New MacBook', 'purchase', 180000, 10, [[30, 25000, null]]);
  }

  // ---------------- Shared helpers for the assistant (ai.js) ----------------
  window.SW = {
    get state() { return state; }, caps, cat, allCats, classify, monthTotals, monthOf, todayISO, shiftMonth, monthLabel, fmt, fmtR, esc, prettyDate,
    nextOcc, ruleNext, perMonth, schedLabel, addD, goalSaved, monthsBetween, GOAL_KINDS, go, toast, merchantKey, MONTHS, dictate,
  };

  // ---------------- Wiring ----------------
  const NAV = [['home', 'Home'], ['activity', 'Activity'], ['add', 'Add'], ['ask', 'Ask ✨'], ['goals', 'Pots'], ['import', 'Import']];
  $('#deskNav').innerHTML = NAV.map(([v, l]) => `<button data-go="${v}">${l}</button>`).join('');
  document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) { e.preventDefault(); go(b.dataset.go); } });
  $('#settingsBtn').onclick = () => go(ui.view === 'prefs' ? 'home' : 'prefs');
  $$('[data-month]').forEach(b => b.onclick = () => { ui.month = shiftMonth(ui.month, +b.dataset.month); renderHome(); });
  ['#search', '#fMonth', '#fCat', '#fDir'].forEach(s => $(s).addEventListener(s === '#search' ? 'input' : 'change', renderActivity));
  window.addEventListener('hashchange', () => go(location.hash.slice(1)));
  window.addEventListener('storage', e => { if (e.key === KEY) { state = load(); render(); } });
  if (!SR) $('#micStatus').textContent = 'Tip: voice works best in Chrome / Safari. You can also use your keyboard’s mic.';

  if (!state.recurring) state.recurring = [];
  const hosted = !!(window.claude && typeof window.claude.use === 'function');
  if (!hosted) runRecurring();   // hosted: wait for the cloud copy first so devices don't double-log
  if (hosted) {
    (async () => {
      const names = ['db', 'user', 'dictation', 'downloads', 'desktop', 'sample'];
      const got = await Promise.all(names.map(n => window.claude.use(n).catch(() => null)));
      names.forEach((n, i) => { caps[n] = got[i]; });
      document.body.classList.toggle('has-ai', !!caps.sample);
      if (caps.dictation) $('#micStatus').textContent = 'Tap to speak';
      if (window.SWAI) SWAI.capsReady();
      renderInstall();
      let id = null;
      try { id = caps.user ? await caps.user.id() : null; } catch (e) {}
      if (caps.db && id) Sync.start(caps.db, id, () => { runRecurring(); render(); });
      else { Sync.setStatus('local'); runRecurring(); render(); }
    })();
  }
  function renderInstall() {
    const box = $('#installBox'); if (!box) return;
    const d = caps.desktop;
    const btn = $('#installDesktop');
    if (d && d.install) d.install.state().then(s => { btn.hidden = s !== 'available'; }).catch(() => {});
    btn.onclick = () => d && d.install.request().catch(() => {});
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && runRecurring()) render(); });
  go(location.hash.slice(1) || 'home');
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
