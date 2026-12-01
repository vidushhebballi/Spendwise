/* Spendwise assistant: cash-flow forecast (local) + "Ask Spendwise" chat on Claude (hosted version). */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const S = () => window.SW;
  let fcChart = null, history = [], busy = false, aborter = null;

  // ---------------- Forecast (pure maths, no AI) ----------------
  function occurrencesIn(rule, month) {
    const sw = S();
    const [y, m] = month.split('-').map(Number);
    const first = `${month}-01`, last = sw.addD(sw.shiftMonth(month, 1) + '-01', -1);
    const out = [];
    let d = sw.nextOcc(rule, sw.addD(first, -1)), guard = 0;
    while (d && d <= last && guard++ < 40) { if (d >= rule.start) out.push(d); d = sw.nextOcc(rule, d); }
    return out;
  }

  function baseline() {
    const sw = S(), st = sw.state, cur = sw.monthOf(sw.todayISO());
    const months = [1, 2, 3].map(i => sw.shiftMonth(cur, -i)).filter(m => st.txns.some(t => sw.monthOf(t.date) === m));
    const n = months.length || 1;
    let out = 0, inc = 0;
    const byCat = {};
    // anything a recurring entry already covers (e.g. salary logged by hand before it was made recurring) is left out
    const covered = new Set((st.recurring || []).map(r => sw.merchantKey(r.desc) + '|' + r.dir));
    for (const t of st.txns) {
      if (!months.includes(sw.monthOf(t.date)) || t.recurringId || covered.has(sw.merchantKey(t.desc) + '|' + t.dir)) continue;
      const k = sw.cat(t.category).kind;
      if (k === 'expense') { const v = t.dir === 'out' ? t.amount : -t.amount; out += v; byCat[t.category] = (byCat[t.category] || 0) + v; }
      else if (k === 'income' && t.dir === 'in') inc += t.amount;
    }
    Object.keys(byCat).forEach(k => byCat[k] = Math.round(byCat[k] / n));
    return { months, out: out / n, inc: inc / n, byCat };
  }

  function forecast(nMonths) {
    const sw = S(), st = sw.state, today = sw.todayISO(), cur = sw.monthOf(today);
    const base = baseline();
    const rows = [];
    let cum = 0;
    for (let i = 0; i < nMonths; i++) {
      const m = sw.shiftMonth(cur, i);
      const dim = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
      let inc = 0, out = 0, save = 0;
      // the rest of this month only: actuals so far + what's still to come
      const frac = i === 0 ? Math.max(0, (dim - +today.slice(8)) / dim) : 1;
      if (i === 0) { const t = sw.monthTotals(m); inc += t.income; out += t.spent; save += t.saved; }
      for (const r of st.recurring || []) {
        if (r.paused) continue;
        const occ = occurrencesIn(r, m).filter(d => i > 0 || d > (r.lastRun || '') && d > today);
        const amt = occ.length * r.amount;
        const k = String(r.category).startsWith('pot:') ? 'saving' : sw.cat(r.category).kind;
        if (k === 'saving') save += r.dir === 'out' ? amt : -amt;
        else if (k === 'income' || r.dir === 'in') inc += amt;
        else if (k === 'expense') out += amt;
      }
      out += base.out * frac;
      inc += base.inc * frac;
      // pot targets: what you'd need to put aside each month to hit them
      for (const g of st.goals) {
        if (!g.target || !g.targetDate) continue;
        const left = g.target - sw.goalSaved(g);
        const ml = sw.monthsBetween(cur, sw.monthOf(g.targetDate));
        if (left > 0 && ml > 0 && m <= sw.monthOf(g.targetDate) && !(st.recurring || []).some(r => r.category === 'pot:' + g.id)) save += (left / ml) * (i === 0 ? frac : 1);
      }
      const net = inc - out - save;
      cum += net;
      rows.push({ month: m, label: sw.monthLabel(m), income: Math.round(inc), spend: Math.round(out), setAside: Math.round(save), net: Math.round(net), cumulative: Math.round(cum) });
    }
    return {
      months: rows,
      assumptions: {
        everydaySpendPerMonth: Math.round(base.out), otherIncomePerMonth: Math.round(base.inc), basedOnMonths: base.months,
        note: 'Recurring entries are counted on their exact dates; everything else uses the average of the last 3 months with data. Pot targets with a date are included as monthly set-asides.',
      },
    };
  }

  function upcoming(days) {
    const sw = S(), today = sw.todayISO(), end = sw.addD(today, days);
    const list = [];
    for (const r of sw.state.recurring || []) {
      if (r.paused) continue;
      let d = sw.ruleNext(r), g = 0;
      while (d && d <= end && g++ < 40) { if (d > today || d > (r.lastRun || '')) list.push({ date: d, r }); d = sw.nextOcc(r, d); }
    }
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }

  function renderForecast() {
    const sw = S();
    const f = forecast(6);
    const rows = f.months;
    const end = rows[rows.length - 1];
    const firstNeg = rows.find(r => r.cumulative < 0);
    const avgNet = rows.slice(1).reduce((s, r) => s + r.net, 0) / Math.max(1, rows.length - 1);
    $('#fcStats').innerHTML = [
      ['Avg monthly in', sw.fmtR(rows.slice(1).reduce((s, r) => s + r.income, 0) / Math.max(1, rows.length - 1))],
      ['Avg monthly out', sw.fmtR(rows.slice(1).reduce((s, r) => s + r.spend, 0) / Math.max(1, rows.length - 1))],
      ['Free each month', (avgNet < 0 ? '−' : '') + sw.fmtR(avgNet), avgNet < 0],
      ['By ' + end.label, (end.cumulative < 0 ? '−' : '') + sw.fmtR(end.cumulative), end.cumulative < 0],
    ].map(([l, v, neg]) => `<div><span class="label">${l}</span><b class="${neg ? 'neg' : ''}">${v}</b></div>`).join('');
    const hasData = sw.state.txns.length || (sw.state.recurring || []).length;
    $('#fcNote').textContent = !hasData ? 'Add a few entries to see a forecast' : firstNeg ? `⚠️ Runs short in ${firstNeg.label}` : 'After bills, spending and pot targets';
    const a = f.assumptions;
    $('#fcAssume').textContent = hasData ? `Everyday spending assumed at ${sw.fmtR(a.everydaySpendPerMonth)}/month${a.basedOnMonths.length ? ' (average of ' + a.basedOnMonths.map(m => sw.monthLabel(m).split(' ')[0]).join(', ') + ')' : ''}. Recurring entries on their dates; pot targets as monthly set-asides.` : '';
    if (window.Chart) {
      const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
      const data = {
        labels: rows.map(r => r.label.split(' ')[0]),
        datasets: [
          { type: 'bar', label: 'In', data: rows.map(r => r.income), backgroundColor: css('--accent') + 'cc', borderRadius: 6, maxBarThickness: 26 },
          { type: 'bar', label: 'Out', data: rows.map(r => r.spend), backgroundColor: css('--warn') + '99', borderRadius: 6, maxBarThickness: 26 },
          { type: 'bar', label: 'Set aside', data: rows.map(r => r.setAside), backgroundColor: '#c9a227aa', borderRadius: 6, maxBarThickness: 26 },
          { type: 'line', label: 'Running total', data: rows.map(r => r.cumulative), borderColor: css('--ink'), backgroundColor: css('--ink'), tension: .3, pointRadius: 3 },
        ],
      };
      const fmtK = v => Math.abs(v) >= 100000 ? (v / 100000).toFixed(1) + 'L' : Math.abs(v) >= 1000 ? Math.round(v / 1000) + 'k' : v;
      if (fcChart) { fcChart.data = data; fcChart.update(); }
      else fcChart = new Chart($('#fcChart'), { data, options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, color: css('--muted') } }, tooltip: { callbacks: { label: c => ' ' + c.dataset.label + ': ' + (c.raw < 0 ? '−' : '') + sw.fmtR(c.raw) } } }, scales: { x: { grid: { display: false }, ticks: { color: css('--muted') } }, y: { grid: { color: css('--line') }, border: { display: false }, ticks: { color: css('--muted'), callback: fmtK } } } } });
    }
    const up = upcoming(30);
    $('#upcomingList').innerHTML = up.length ? up.map(({ date, r }) => {
      const pot = String(r.category).startsWith('pot:') && sw.state.goals.find(g => g.id === r.category.slice(4));
      const c = pot ? { icon: sw.GOAL_KINDS[pot.kind].icon, color: sw.GOAL_KINDS[pot.kind].color, name: 'Pot · ' + pot.name } : sw.cat(r.category);
      return `<li class="txn"><span class="cat-ico" style="background:${c.color}22">${c.icon}</span><div style="min-width:0"><div class="t1">${sw.esc(r.desc)}</div><div class="t2">${sw.esc(sw.prettyDate(date))} · ${sw.esc(c.name)}</div></div><div class="amt ${r.dir === 'in' ? 'in' : ''}">${r.dir === 'in' ? '+' : ''}${sw.fmt(r.amount)}</div></li>`;
    }).join('') : '<div class="empty">No recurring entries due. Say “rent 22000 on the 5th of every month” to add one.</div>';
  }

  // ---------------- Data tools the assistant can call ----------------
  function catName(id) { const sw = S(); if (String(id).startsWith('pot:')) { const g = sw.state.goals.find(x => x.id === id.slice(4)); return g ? 'Pot: ' + g.name : 'Pot'; } return sw.cat(id).name; }
  function findCat(name) {
    if (!name) return null;
    const n = String(name).toLowerCase();
    const c = S().allCats().find(c => c.id === n || c.name.toLowerCase() === n) || S().allCats().find(c => c.name.toLowerCase().includes(n));
    return c ? c.id : null;
  }
  function monthSummary(m) {
    const sw = S(), t = sw.monthTotals(m);
    const byCategory = Object.entries(t.byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ category: catName(k), amount: Math.round(v) }));
    const count = sw.state.txns.filter(x => sw.monthOf(x.date) === m).length;
    return { month: m, label: sw.monthLabel(m), spent: Math.round(t.spent), moneyIn: Math.round(t.income), setAside: Math.round(t.saved), leftOver: Math.round(t.income - t.spent - t.saved), transactions: count, byCategory };
  }
  const TOOLS = [
    {
      name: 'monthly_totals',
      description: 'Totals for recent months: spent, money in, set aside, left over, and spending by category. Use for trends, comparisons and reviews.',
      inputSchema: { type: 'object', properties: { months: { type: 'integer', description: 'How many months back including the current one (1-24). Default 6.' }, endMonth: { type: 'string', description: 'YYYY-MM to end at. Default: current month.' } } },
      execute: ({ months, endMonth } = {}) => {
        const sw = S(), end = /^\d{4}-\d{2}$/.test(endMonth || '') ? endMonth : sw.monthOf(sw.todayISO());
        const n = Math.max(1, Math.min(24, +months || 6));
        return { today: sw.todayISO(), months: [...Array(n)].map((_, i) => monthSummary(sw.shiftMonth(end, i - n + 1))) };
      },
    },
    {
      name: 'query_transactions',
      description: 'Search individual transactions. Filter by date range, category name, text in the description, and direction. Returns matching rows (newest first) and their total.',
      inputSchema: { type: 'object', properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' }, category: { type: 'string' }, search: { type: 'string' }, direction: { type: 'string', enum: ['out', 'in'] }, minAmount: { type: 'number' }, limit: { type: 'integer', description: 'Max rows, default 40, max 150' } } },
      execute: ({ from, to, category, search, direction, minAmount, limit } = {}) => {
        const sw = S(), cid = findCat(category), q = (search || '').toLowerCase();
        let rows = sw.state.txns.filter(t => (!from || t.date >= from) && (!to || t.date <= to) && (!category || t.category === cid) && (!direction || t.dir === direction) && (!minAmount || t.amount >= minAmount) && (!q || (t.desc + ' ' + (t.raw || '') + ' ' + (t.note || '')).toLowerCase().includes(q)));
        rows.sort((a, b) => b.date.localeCompare(a.date));
        const total = rows.reduce((s, t) => s + (t.dir === 'out' ? t.amount : -t.amount), 0);
        const n = Math.min(150, +limit || 40);
        return { matched: rows.length, netOut: Math.round(total), shown: Math.min(n, rows.length), rows: rows.slice(0, n).map(t => ({ date: t.date, description: t.desc, amount: t.amount, direction: t.dir, category: catName(t.category), recurring: !!t.recurringId, paidVia: t.method || undefined })) };
      },
    },
    {
      name: 'get_recurring',
      description: 'The recurring entries the user has set up (salary, rent, subscriptions, SIPs) with schedule, next date and monthly equivalent.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        const sw = S();
        return { recurring: (sw.state.recurring || []).map(r => ({ description: r.desc, amount: r.amount, direction: r.dir, category: catName(r.category), schedule: sw.schedLabel(r), next: r.paused ? 'paused' : sw.ruleNext(r), perMonth: Math.round(r.amount * sw.perMonth(r)) })) };
      },
    },
    {
      name: 'find_repeat_payments',
      description: 'Detect payments that repeat across months (likely subscriptions, EMIs, memberships) that are NOT yet set up as recurring, plus any whose amount went up.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        const sw = S(), groups = {};
        for (const t of sw.state.txns) {
          if (t.dir !== 'out' || t.recurringId || sw.cat(t.category).kind === 'transfer') continue;
          const k = sw.merchantKey(t.desc); if (k.length < 3) continue;
          (groups[k] = groups[k] || []).push(t);
        }
        const out = [];
        for (const [k, list] of Object.entries(groups)) {
          const months = [...new Set(list.map(t => sw.monthOf(t.date)))].sort();
          if (months.length < 2) continue;
          const amts = list.map(t => t.amount), avg = amts.reduce((a, b) => a + b, 0) / amts.length;
          const spread = Math.max(...amts) / Math.min(...amts);
          list.sort((a, b) => a.date.localeCompare(b.date));
          out.push({ merchant: list[list.length - 1].desc, category: catName(list[0].category), monthsSeen: months.length, timesPaid: list.length, typicalAmount: Math.round(avg), steadyAmount: spread < 1.15, latestAmount: list[list.length - 1].amount, firstAmount: list[0].amount, lastPaid: list[list.length - 1].date });
        }
        return { candidates: out.sort((a, b) => b.monthsSeen - a.monthsSeen || b.typicalAmount - a.typicalAmount).slice(0, 40) };
      },
    },
    {
      name: 'get_pots',
      description: 'Savings pots (investments, vacation, big purchases, emergency fund): saved so far, target, target date, monthly amount still needed.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        const sw = S(), cur = sw.monthOf(sw.todayISO());
        return { pots: sw.state.goals.map(g => {
          const saved = sw.goalSaved(g), ml = g.targetDate ? sw.monthsBetween(cur, sw.monthOf(g.targetDate)) : null;
          const last3 = g.entries.filter(e => e.date >= sw.addD(sw.todayISO(), -92)).reduce((s, e) => s + e.amount, 0) / 3;
          return { name: g.name, type: sw.GOAL_KINDS[g.kind].label, saved: Math.round(saved), target: g.target, targetDate: g.targetDate, monthsLeft: ml, neededPerMonth: g.target && ml > 0 ? Math.max(0, Math.ceil((g.target - saved) / ml)) : null, averageAddedPerMonthLast3: Math.round(last3) };
        }) };
      },
    },
    {
      name: 'get_forecast',
      description: 'Projected cash flow month by month: income, spending, set-asides, net and running total. Built from recurring entries, a 3-month average of other spending/income, and pot targets.',
      inputSchema: { type: 'object', properties: { months: { type: 'integer', description: '1-12, default 6' } } },
      execute: ({ months } = {}) => forecast(Math.max(1, Math.min(12, +months || 6))),
    },
    {
      name: 'list_categories',
      description: 'Category names available in the app.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => ({ categories: S().allCats().map(c => c.name) }),
    },
  ];

  function systemText() {
    const sw = S();
    return [
      'You are Spendwise, a sharp, friendly money analyst built into the user\'s personal expense tracker in India.',
      `Today is ${sw.todayISO()}. Currency is INR: write amounts like ₹1,25,000 (Indian digit grouping), round to the rupee.`,
      'Always call the tools to get real numbers before answering; never invent or estimate figures you could look up. If data is thin, say so briefly.',
      'Style: lead with the direct answer in one or two sentences. Then up to 5 short bullets with the key numbers. End with 1–3 specific, practical suggestions when they help. Plain text with **bold** and "- " bullets only; no tables, no headings larger than a bold line.',
      'Forecasts are estimates (recurring entries + recent averages); say that in one short clause when you forecast.',
      'You are not a licensed financial adviser: you can explain options and trade-offs for investing or loans, but do not recommend specific products.',
    ].join('\n');
  }

  // minimal, safe markdown: escape first, then **bold**, bullets, paragraphs
  function md(text) {
    const esc = S().esc;
    const lines = String(text || '').split('\n');
    let html = '', inList = false;
    const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>');
    for (const raw of lines) {
      const l = raw.trimEnd();
      const li = l.match(/^\s*(?:[-•*]|\d+[.)])\s+(.*)$/);
      if (li) { if (!inList) { html += '<ul>'; inList = true; } html += '<li>' + inline(li[1]) + '</li>'; continue; }
      if (inList) { html += '</ul>'; inList = false; }
      const h = l.match(/^#{1,4}\s+(.*)$/);
      if (h) html += '<h4>' + inline(h[1]) + '</h4>';
      else if (l.trim()) html += '<p>' + inline(l) + '</p>';
    }
    if (inList) html += '</ul>';
    return html;
  }

  const PROMPTS = {
    review: () => {
      const sw = S(), today = sw.todayISO(), cur = sw.monthOf(today);
      const m = +today.slice(8) <= 7 ? sw.shiftMonth(cur, -1) : cur;
      return `Give me my monthly review for ${sw.monthLabel(m, true)}: how much came in, went out and got set aside; what changed vs the month before and which categories drove it; anything unusual; and 2–3 concrete things to do next month.`;
    },
    forecast: () => 'Forecast my next 6 months. Will I have money left over each month, and am I on track for my pot targets? Flag any month that looks tight.',
    subs: () => 'Which subscriptions and repeat payments am I paying for? Include ones I haven\'t set up as recurring yet, what they cost per month and per year, and any that went up.',
    cut: () => 'Where could I realistically cut back about ₹5,000 a month without changing my life much? Use my actual spending.',
    afford: () => 'Can I afford a ₹60,000 purchase next month without touching my pots? Show the maths.',
  };
  const CHIPS = [['review', '📅 Monthly review'], ['forecast', '📈 6-month forecast'], ['subs', '🔁 My subscriptions'], ['cut', '✂️ Where to cut ₹5k'], ['afford', '🛍️ Can I afford ₹60k?']];

  function addMsg(role, html, cls) {
    const el = document.createElement('div');
    el.className = 'msg ' + role + (cls ? ' ' + cls : '');
    if (role === 'user') el.textContent = html; else el.innerHTML = html;
    $('#chatLog').appendChild(el);
    $('#chatLog').scrollTop = $('#chatLog').scrollHeight;
    return el;
  }

  async function ask(question) {
    const sw = S(), sample = sw.caps.sample;
    question = String(question || '').trim();
    if (!question || busy) return;
    if (!sample) { sw.go('ask'); return; }
    busy = true; $('#chatSend').textContent = 'Stop';
    addMsg('user', question);
    const bubble = addMsg('bot', '<span class="thinking">Looking at your numbers…</span>');
    history.push({ role: 'user', content: question });
    const convo = history.slice(-12).map((m, i) => ({ role: m.role, content: m.content }));
    if (convo[0].role !== 'user') convo.shift();
    convo[0] = { role: 'user', content: systemText() + '\n\n---\n\n' + convo[0].content };
    aborter = new AbortController();
    try {
      const res = await sample(convo, {
        model: 'claude-opus-5-5', modelTier: 'complex', cache: false, signal: aborter.signal,
        tools: TOOLS,
        onText: ({ text }) => { if (text) { bubble.innerHTML = md(text); $('#chatLog').scrollTop = $('#chatLog').scrollHeight; } },
      });
      const text = (res && res.text) || '';
      bubble.innerHTML = md(text) || '<span class="thinking">(no answer)</span>';
      if (res && res.truncated) bubble.innerHTML += '<p class="muted small">(answer was cut short)</p>';
      if (res && res.modelApplied) $('#aiModel').textContent = 'Model: ' + res.modelApplied;
      history.push({ role: 'assistant', content: text });
    } catch (e) {
      history.pop();
      const code = e && e.code;
      if (e && e.name === 'AbortError' || code === 'aborted') { bubble.innerHTML = (e.text ? md(e.text) : '') + '<p class="muted small">Stopped.</p>'; }
      else if (code === 'not_granted') { bubble.remove(); $('#aiOff').hidden = false; $('#aiOff').querySelector('span').textContent = 'You chose not to let Spendwise use Claude. Reload the page to be asked again.'; }
      else if (code === 'rate_limited') { bubble.className = 'msg err'; bubble.textContent = 'You’ve hit your Claude usage limit for now — try again a bit later.'; }
      else { bubble.className = 'msg err'; bubble.textContent = 'Couldn’t get an answer: ' + ((e && e.message) || 'unknown error'); }
    } finally {
      busy = false; aborter = null; $('#chatSend').textContent = 'Ask';
    }
  }

  // ---------------- Wiring ----------------
  function capsReady() {
    const sw = S();
    const on = !!sw.caps.sample;
    $('#aiOff').hidden = on;
    $('#chatForm').hidden = !on;
    $('#aiChips').hidden = !on;
    $('#chatMic').hidden = !(on && sw.caps.dictation);
  }
  $('#aiChips').innerHTML = CHIPS.map(([k, l]) => `<button type="button" class="chip" data-p="${k}">${l}</button>`).join('');
  $('#aiChips').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) ask(PROMPTS[b.dataset.p]()); });
  $('#chatForm').addEventListener('submit', e => {
    e.preventDefault();
    if (busy) { aborter && aborter.abort(); return; }
    const q = $('#chatText').value; $('#chatText').value = ''; $('#chatText').style.height = '';
    ask(q);
  });
  $('#chatText').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#chatForm').requestSubmit(); } });
  $('#chatText').addEventListener('input', e => { e.target.style.height = 'auto'; e.target.style.height = Math.min(160, e.target.scrollHeight) + 'px'; });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-ask]');
    if (!b) return;
    S().go('ask');
    ask(PROMPTS[b.dataset.ask]());
  });
  // voice questions via Claude dictation
  let listening = false;
  $('#chatMic').addEventListener('click', () => {
    const sw = S();
    if (!sw.caps.dictation) return;
    if (listening) { sw.caps.dictation.stop().catch(() => {}); return; }
    const base = $('#chatText').value.trim();
    let fin = '';
    sw.dictate({
      partial: text => { $('#chatText').value = [base, fin, text].filter(Boolean).join(' '); },
      final: text => { fin = [fin, text.trim()].filter(Boolean).join(' '); $('#chatText').value = [base, fin].filter(Boolean).join(' '); },
      state: st => {
        const was = listening;
        listening = st === 'listening';
        $('#chatMic').classList.toggle('listening', listening);
        if (was && !listening && fin) $('#chatForm').requestSubmit();
      },
    }).catch(() => { listening = false; $('#chatMic').classList.remove('listening'); });
  });

  window.SWAI = { render: renderForecast, capsReady, forecast, ask };
  capsReady();
})();
