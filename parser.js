// Natural-language expense parser for dictated / typed input.
// "spent 450 on swiggy and 200 for auto yesterday, netflix 649 by card"
//   -> [{amount:450, desc:'Swiggy', date}, {amount:200, desc:'Auto'}, {amount:649, desc:'Netflix', method:'Card'}]
(function (root) {
  const ONES = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const MULTS = { thousand: 1000, lakh: 100000, lakhs: 100000, lac: 100000, lacs: 100000, crore: 10000000, crores: 10000000 };

  // Convert spelled-out numbers ("two thousand five hundred") into digits.
  function wordsToDigits(text) {
    const tokens = text.split(/(\s+)/);
    const out = [];
    let i = 0;
    while (i < tokens.length) {
      const w = tokens[i].toLowerCase().replace(/[^a-z-]/g, '');
      const isNumWord = x => x in ONES || x in TENS || x === 'hundred' || x in MULTS || /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)$/.test(x);
      if (w && (isNumWord(w) || (w === 'a' && /^\s+$/.test(tokens[i + 1] || '') && /^(hundred|thousand|lakh)/i.test(tokens[i + 2] || '')))) {
        let total = 0, current = 0, j = i, consumed = i, any = false;
        while (j < tokens.length) {
          const tok = tokens[j];
          if (/^\s+$/.test(tok)) { j++; continue; }
          const x = tok.toLowerCase().replace(/[^a-z-]/g, '');
          const trailing = tok.match(/[^a-zA-Z-]+$/);
          if (x === 'a' && !any) { current = 1; any = true; }
          else if (x in ONES) { current += ONES[x]; any = true; }
          else if (x in TENS) { current += TENS[x]; any = true; }
          else if (/-/.test(x) && x.split('-')[0] in TENS && x.split('-')[1] in ONES) { current += TENS[x.split('-')[0]] + ONES[x.split('-')[1]]; any = true; }
          else if (x === 'hundred') { current = (current || 1) * 100; any = true; }
          else if (x in MULTS) { total += (current || 1) * MULTS[x]; current = 0; any = true; }
          else if (x === 'and' && any) {
            // "five hundred and fifty" — only continue if next word is a number word
            let k = j + 1; while (k < tokens.length && /^\s+$/.test(tokens[k])) k++;
            const nx = (tokens[k] || '').toLowerCase().replace(/[^a-z-]/g, '');
            if (!(nx in ONES || nx in TENS)) break;
          }
          else break;
          consumed = j;
          j++;
          if (trailing) break; // punctuation ends the number
        }
        if (any) {
          const lastTok = tokens[consumed];
          const trail = (lastTok.match(/[^a-zA-Z-]+$/) || [''])[0];
          out.push(String(total + current) + trail);
          i = consumed + 1;
          continue;
        }
      }
      out.push(tokens[i]);
      i++;
    }
    return out.join('');
  }

  // ---------- Dates ----------
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

  function iso(d) {
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function monthIdx(s) { return MONTHS.indexOf(s.slice(0, 3).toLowerCase()); }
  function dayMonth(day, mIdx, today) {
    let d = new Date(today.getFullYear(), mIdx, day);
    if (d > today) d = new Date(today.getFullYear() - 1, mIdx, day); // assume past
    return d;
  }

  const DATE_PATTERNS = [
    { re: /\s*@@(\d{4})-(\d{2})-(\d{2})@@/, fn: (m) => new Date(+m[1], +m[2] - 1, +m[3]) },
    { re: /\b(?:on\s+)?(?:the\s+)?day before yesterday\b/i, fn: (m, t) => addDays(t, -2) },
    { re: /\b(?:on\s+)?yesterday(?:'s)?\b/i, fn: (m, t) => addDays(t, -1) },
    { re: /\b(?:on\s+)?today(?:'s)?\b|\bthis (?:morning|afternoon|evening)\b|\btonight\b/i, fn: (m, t) => t },
    { re: /\blast night\b/i, fn: (m, t) => addDays(t, -1) },
    { re: /\b(\d{1,2}|a|one|two|three|four|five|six|seven)\s+days?\s+ago\b/i, fn: (m, t) => {
      const n = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }[m[1].toLowerCase()] || parseInt(m[1], 10);
      return addDays(t, -n);
    } },
    { re: new RegExp('\\b(?:on\\s+)?(?:last\\s+|this\\s+|past\\s+)?(' + WEEKDAYS.join('|') + ')\\b', 'i'), fn: (m, t) => {
      const target = WEEKDAYS.indexOf(m[1].toLowerCase());
      let diff = (t.getDay() - target + 7) % 7;
      if (diff === 0) diff = 7; // "monday" said on a monday -> last week's
      return addDays(t, -diff);
    } },
    // 25th november / 25 nov / 25th of nov
    { re: new RegExp('\\b(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + MONTH_RE + '\\b', 'i'), fn: (m, t) => dayMonth(+m[1], monthIdx(m[2]), t) },
    // november 25 / nov 25th
    { re: new RegExp('\\b(?:on\\s+)?' + MONTH_RE + '\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b', 'i'), fn: (m, t) => dayMonth(+m[2], monthIdx(m[1]), t) },
    // 25/11 or 25/11/2026 or 25-11-26
    { re: /\b(?:on\s+)?(\d{1,2})(?:[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?|\.(\d{1,2})\.(\d{2,4}))\b/, fn: (m, t) => {
      if (m[4]) { m[2] = m[4]; m[3] = m[5]; }
      if (!m[2] || +m[2] > 12 || +m[1] > 31) return null;
      if (m[3]) { let y = +m[3]; if (y < 100) y += 2000; return new Date(y, +m[2] - 1, +m[1]); }
      return dayMonth(+m[1], +m[2] - 1, t);
    } },
    // "on the 3rd", "on 25th"
    { re: /\bon\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/i, fn: (m, t) => {
      let d = new Date(t.getFullYear(), t.getMonth(), +m[1]);
      if (d > t) d = new Date(t.getFullYear(), t.getMonth() - 1, +m[1]);
      return d;
    } },
  ];

  function extractDate(text, today) {
    for (const p of DATE_PATTERNS) {
      const m = text.match(p.re);
      if (m) {
        const d = p.fn(m, today);
        if (d && !isNaN(d)) return { date: iso(d), text: (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() };
      }
    }
    return { date: null, text };
  }

  // ---------- Recurring schedules ----------
  const ORD = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5, last: -1 };
  const ordNum = s => { s = s.toLowerCase(); if (s in ORD) return ORD[s]; const n = parseInt(s, 10); return isNaN(n) ? null : n; };
  const ORD_RE = '\\b(first|second|third|fourth|fifth|last|\\d{1,2}(?:st|nd|rd|th)?)';
  const EVERY = '(?:every|each|of\\s+every|of\\s+each|a|per)';
  const SCHED = [
    // 1st working day of every month / last working day each month
    { re: new RegExp('(?:on\\s+)?(?:the\\s+)?' + ORD_RE + '\\s+(?:working|business|work)\\s*days?\\s*(?:of\\s+)?' + EVERY + '\\s*month', 'i'),
      fn: m => ({ freq: 'monthly', nth: ordNum(m[1]), working: true }) },
    { re: new RegExp('(?:every|each)\\s+month\\s+on\\s+(?:the\\s+)?' + ORD_RE + '\\s+(?:working|business)\\s*days?', 'i'),
      fn: m => ({ freq: 'monthly', nth: ordNum(m[1]), working: true }) },
    // 5th of every month / last day of every month
    { re: new RegExp('(?:on\\s+)?(?:the\\s+)?' + ORD_RE + '(?:\\s+day)?\\s*(?:of\\s+)?' + EVERY + '\\s*month', 'i'),
      fn: m => ({ freq: 'monthly', day: ordNum(m[1]) }) },
    { re: new RegExp('(?:every|each)\\s+month\\s+on\\s+(?:the\\s+)?' + ORD_RE, 'i'), fn: m => ({ freq: 'monthly', day: ordNum(m[1]) }) },
    { re: new RegExp('monthly\\s+on\\s+(?:the\\s+)?' + ORD_RE, 'i'), fn: m => ({ freq: 'monthly', day: ordNum(m[1]) }) },
    // every monday / weekly on friday
    { re: new RegExp('(?:every|each|weekly\\s+on)\\s+(' + WEEKDAYS.join('|') + ')s?', 'i'), fn: m => ({ freq: 'weekly', weekday: WEEKDAYS.indexOf(m[1].toLowerCase()) }) },
    { re: /\b(?:every|each|per|a)\s+(?:week|wk)\b|\bweekly\b/i, fn: () => ({ freq: 'weekly' }) },
    { re: /\b(?:every|each|per|a)\s+month\b|\bmonthly\b|\bmonthy\b/i, fn: () => ({ freq: 'monthly' }) },
    { re: /\b(?:every|each|per|a)\s+(?:year|annum)\b|\byearly\b|\bannual(?:ly)?\b/i, fn: () => ({ freq: 'yearly' }) },
    { re: /\b(?:every|each|per|a)\s+day\b|\bdaily\b/i, fn: () => ({ freq: 'daily' }) },
  ];
  const SCHED_FILLER = /\b(?:and\s+)?(?:please\s+)?(?:schedule[ds]?|scheduling|set\s*up|setup|recurring|recurrent|repeat(?:s|ing)?|automate[ds]?|automatic(?:ally)?|auto|standing|entry|entries|it|this|as\s+an?)\b/gi;

  function extractSchedule(text) {
    for (const p of SCHED) {
      const m = text.match(p.re);
      if (m) {
        const sched = p.fn(m);
        let rest = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
        rest = rest.replace(SCHED_FILLER, ' ').replace(/\s+/g, ' ').trim();
        return { schedule: sched, text: rest };
      }
    }
    return { schedule: null, text };
  }

  // ---------- Payment method ----------
  const METHODS = [
    { re: /\b(?:by|via|using|through|with|on)?\s*(?:my\s+)?credit\s*card\b/i, v: 'Credit card' },
    { re: /\b(?:by|via|using|through|with|on)?\s*(?:my\s+)?debit\s*card\b/i, v: 'Debit card' },
    { re: /\b(?:by|via|using|through|with|on)\s+(?:my\s+)?card\b|\bcard payment\b/i, v: 'Card' },
    { re: /\b(?:by|via|using|through|with|on|in)\s+(?:g\s?pay|google pay|phone\s?pe|paytm|upi|bhim|cred)\b/i, v: 'UPI' },
    { re: /\b(?:by|via|using|through|with|on|in|paid)\s+cash\b|\bin cash\b/i, v: 'Cash' },
    { re: /\b(?:by|via|using|through|with)\s+(?:net\s?banking|neft|imps|bank transfer)\b/i, v: 'Bank transfer' },
    { re: /(?<!withdrew\s|withdrawn\s|atm\s)\bcash\b(?!\s*(?:withdrawal|back|wdl))/i, v: 'Cash' },
    { re: /\b(?:g\s?pay|google pay|phone\s?pe|paytm|upi)\b/i, v: 'UPI' },
  ];
  function extractMethod(text) {
    for (const m of METHODS) {
      const mm = text.match(m.re);
      if (mm) return { method: m.v, text: (text.slice(0, mm.index) + ' ' + text.slice(mm.index + mm[0].length)).replace(/\s+/g, ' ').trim() };
    }
    return { method: null, text };
  }

  // ---------- Amounts ----------
  // matches ₹450, rs 450, rs. 1,200, 1.5k, 2 lakh, 450 rupees, 450/-
  const AMT_RE = /(?:(₹|rs\.?|inr|rupees)\s*)?(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?!\d|st\b|nd\b|rd\b|th\b)\s*(k\b|thousand\b|lakhs?\b|lacs?\b|crores?\b)?\s*(\/-|rupees?\b|rs\b\.?|bucks\b|inr\b)?/gi;

  function findAmounts(text) {
    text = text.replace(/@@[\d-]+@@|§§\d+§§/g, x => ' '.repeat(x.length));
    const res = [];
    let m;
    AMT_RE.lastIndex = 0;
    while ((m = AMT_RE.exec(text))) {
      let v = parseFloat(m[2].replace(/,/g, ''));
      const mult = (m[3] || '').toLowerCase();
      if (mult === 'k' || mult === 'thousand') v *= 1000;
      else if (mult.startsWith('lakh') || mult.startsWith('lac')) v *= 100000;
      else if (mult.startsWith('crore')) v *= 10000000;
      const currency = !!(m[1] || m[4]) || !!mult;
      // what follows the number (to spot quantities like "2 coffees")
      const after = text.slice(m.index + m[0].length).match(/^\s*([a-z]+)/i);
      res.push({ value: Math.round(v * 100) / 100, index: m.index, end: m.index + m[0].length, raw: m[0], currency, nextWord: after ? after[1] : null });
    }
    // drop quantities: small bare numbers followed by a word, when other amounts exist
    if (res.length > 1) {
      const filtered = res.filter(a => a.currency || !(a.value < 10 && Number.isInteger(a.value) && a.nextWord));
      if (filtered.length) return filtered;
    }
    return res;
  }

  const FILLER = new Set(['i', 'ive', "i've", 'we', 'spent', 'spend', 'spending', 'paid', 'pay', 'paying', 'bought', 'buy', 'got', 'get', 'for', 'on', 'at', 'to', 'the', 'a', 'an', 'of', 'rupees', 'rupee', 'rs', 'bucks', 'inr', 'was', 'were', 'is', 'and', 'also', 'then', 'plus', 'my', 'me', 'some', 'it', 'total', 'around', 'about', 'approx', 'approximately', 'roughly', 'worth', 'just', 'gave', 'give', 'had', 'have', 'did', 'made', 'make', 'payment', 'expense', 'another', 'with', 'in', 'from', 'towards', 'like', 'so', 'um', 'uh', 'okay', 'ok', 'cost', 'costs', 'costed', 'amount', 'that', 'this', 'which', 'received', 'receive', 'credited', 'every', 'each', 'schedule', 'scheduled', 'recurring', 'via', 'by', 'using', 'through']);
  // keep these words when they are part of a description start ("gift for mom")
  function cleanDesc(s) {
    let words = s.replace(/@@[\d-]+@@|§§\d+§§/g, ' ').replace(/[₹]/g, ' ').replace(/[^\p{L}\p{N}&'.\-\s]/gu, ' ').split(/\s+/).filter(Boolean);
    // strip filler from both ends only, keep inner words ("lunch with friends")
    while (words.length && FILLER.has(words[0].toLowerCase().replace(/[.']/g, ''))) words.shift();
    while (words.length && FILLER.has(words[words.length - 1].toLowerCase().replace(/[.']/g, ''))) words.pop();
    let out = words.join(' ').replace(/^[.\-]+|[.\-]+$/g, '').trim();
    if (!out) return '';
    return out.charAt(0).toUpperCase() + out.slice(1);
  }

  // Split on natural separators; keep the separator so non-amount chunks can be re-joined.
  const SEP_RE = /(\s*[;\n]\s*|\s*,(?!\d{2,3}\b)\s*|(?<!\brs|\bRs|\bRS|\bno)\.(?=\s|$)\s*|\s+(?:and then|and also|after that|apart from that|other than that|also|then|plus|and|next|another)\s+)/i;

  function splitChunks(text) {
    const parts = text.split(SEP_RE);
    const chunks = [];
    for (let i = 0; i < parts.length; i += 2) {
      chunks.push({ text: parts[i] || '', sep: parts[i + 1] || '' });
    }
    return chunks.filter(c => c.text.trim() || c.sep.trim());
  }

  // Split one chunk that has several amounts, e.g. "swiggy 450 uber 200" or "450 swiggy 200 uber".
  function splitByAmounts(text, amts) {
    const before = cleanDesc(text.slice(0, amts[0].index));
    const amountFirst = !before;
    const items = [];
    if (amountFirst) {
      for (let i = 0; i < amts.length; i++) {
        const end = i + 1 < amts.length ? amts[i + 1].index : text.length;
        items.push(text.slice(amts[i].index, end));
      }
    } else {
      let start = 0;
      for (let i = 0; i < amts.length; i++) {
        items.push(text.slice(start, amts[i].end));
        start = amts[i].end;
      }
      const tail = text.slice(start);
      if (cleanDesc(tail)) items[items.length - 1] += tail; // trailing words belong to last
    }
    return items;
  }

  /**
   * Parse free text into expense items.
   * @returns {Array<{amount, desc, date, method, dir, raw}>}
   */
  function parse(input, opts) {
    opts = opts || {};
    const today = opts.today ? new Date(opts.today) : new Date();
    today.setHours(12, 0, 0, 0);
    let text = wordsToDigits(String(input || ''))
      .replace(/(\d)\s*k\b/gi, '$1k')
      .replace(/\s+/g, ' ');

    // 1. coarse chunks by separators
    const scheds = [];
    let chunks = splitChunks(text).map(c => {
      const sc = extractSchedule(c.text);
      if (sc.schedule) { scheds.push(sc.schedule); c = { ...c, text: sc.text + ' §§' + (scheds.length - 1) + '§§' }; }
      const d = extractDate(c.text, today);
      // keep the date phrase out of amount detection, re-attach as a marker
      const t = d.date ? d.text + ' @@' + d.date + '@@' : c.text;
      return { ...c, text: t, amts: findAmounts(d.text) };
    });

    // 2. merge chunks that have no amount into a neighbour
    const merged = [];
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      if (c.amts.length) { merged.push({ text: c.text, sep: c.sep }); continue; }
      const dateOnly = extractDate(c.text, today);
      const leftover = cleanDesc(dateOnly.text);
      const next = chunks[i + 1];
      const nextDescFirst = next && next.amts.length && cleanDesc(next.text.slice(0, next.amts[0].index));
      const hasSched = /§§\d+§§/.test(c.text);
      if (!leftover && dateOnly.date && !hasSched) { merged.push({ text: c.text, sep: c.sep, dateOnly: true }); continue; }
      if (!leftover && !hasSched) continue;
      if (!leftover && hasSched && merged.length) {
        // a schedule phrase on its own ("…credited today. every month") belongs to the entry before it
        const prev = merged[merged.length - 1];
        prev.text = prev.text + ' ' + c.text; prev.sep = c.sep;
      } else if (next && (nextDescFirst || !merged.length)) {
        next.text = c.text + (c.sep.trim() === ',' ? ', ' : ' ' + (c.sep.trim() || '') + ' ') + next.text;
        next.amts = findAmounts(next.text);
      } else if (merged.length) {
        const prev = merged[merged.length - 1];
        prev.text = prev.text + ' ' + (prev.sep.trim() || '') + ' ' + c.text;
        prev.sep = c.sep;
      }
    }

    // 3. items: dates carry forward; first date seen also applies backwards to undated items
    const items = [];
    let currentDate = null;
    for (const c of merged) {
      if (c.dateOnly) { currentDate = extractDate(c.text, today).date; continue; }
      const amts = findAmounts(c.text);
      const pieces = amts.length > 1 ? splitByAmounts(c.text, amts) : [c.text];
      for (const piece of pieces) {
        const dm = extractDate(piece, today);
        if (dm.date) currentDate = dm.date;
        const sm = dm.text.match(/§§(\d+)§§/);
        const sc = sm ? { schedule: scheds[+sm[1]], text: dm.text.replace(/\s*§§\d+§§/g, ' ') } : extractSchedule(dm.text);
        const mm = extractMethod(sc.text);
        const a = findAmounts(mm.text);
        if (!a.length) continue;
        // choose the currency-marked amount, else the largest
        const pick = a.find(x => x.currency) || a.reduce((p, x) => (x.value > p.value ? x : p));
        const b = cleanDesc(mm.text.slice(0, pick.index));
        const af = cleanDesc(mm.text.slice(pick.end));
        let desc = b ? (af ? b + ' ' + af.charAt(0).toLowerCase() + af.slice(1) : b) : af;
        const isIncome = /\b(received|got paid|salary|credited|refund(?:ed)?|cashback|earned|income|reimburs\w*|got back)\b/i.test(piece);
        const isSaving = /\b(set aside|put aside|saved|save|moved|transferred|put)\b.*\b(into|in|to|towards|for)\b/i.test(piece);
        items.push({
          amount: pick.value,
          desc: desc || 'Expense',
          date: dm.date || null,
          _explicitDate: !!dm.date,
          method: mm.method,
          schedule: sc.schedule,
          dir: isIncome ? 'in' : 'out',
          saving: isSaving,
          raw: piece.replace(/\s*(@@[\d-]+@@|§§\d+§§)/g, '').trim(),
        });
        if (dm.date) items[items.length - 1].date = dm.date;
        else if (currentDate) items[items.length - 1].date = currentDate;
      }
    }
    const firstDated = items.find(i => i.date);
    items.forEach(i => {
      i.dated = !!i._explicitDate;
      if (!i.date) i.date = firstDated ? firstDated.date : iso(today);
      delete i._explicitDate;
    });
    return items;
  }

  const api = { parse, wordsToDigits, extractDate, extractSchedule, findAmounts, cleanDesc, iso };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Parser = api;
})(typeof window !== 'undefined' ? window : globalThis);
