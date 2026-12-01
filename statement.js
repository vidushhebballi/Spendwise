// Bank / card statement parsing: CSV, XLS/XLSX (via SheetJS) and PDF (via pdf.js).
(function (root) {
  const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

  // Indian statements are day-first. Returns 'YYYY-MM-DD' or null.
  function parseDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date && !isNaN(v)) return iso(v);
    if (typeof v === 'number' && v > 20000 && v < 80000) { // Excel serial
      const d = new Date(Math.round((v - 25569) * 86400000));
      return iso(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
    if (m) return iso(new Date(+m[1], +m[2] - 1, +m[3]));
    m = s.match(/^(\d{1,2})[-\/. ](\d{1,2})[-\/. ](\d{2,4})\b/);
    if (m) {
      let y = +m[3]; if (y < 100) y += 2000;
      if (+m[2] > 12 || +m[1] > 31) return null;
      return iso(new Date(y, +m[2] - 1, +m[1]));
    }
    m = s.match(/^(\d{1,2})[-\/. ]?([A-Za-z]{3,9})[-\/., ]+'?(\d{2,4})\b/);
    if (m) {
      const k = m[2].toLowerCase();
      const mi = MON[k.slice(0, 4)] ?? MON[k.slice(0, 3)];
      if (mi != null) { let y = +m[3]; if (y < 100) y += 2000; return iso(new Date(y, mi, +m[1])); }
    }
    m = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/);
    if (m && MON[m[1].slice(0, 3).toLowerCase()] != null) return iso(new Date(+m[3], MON[m[1].slice(0, 3).toLowerCase()], +m[2]));
    return null;
  }

  // "1,234.50", "₹ 1,234.50 Dr", "(500.00)", "-500" -> {value, sign:'dr'|'cr'|null}
  function parseAmount(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isNaN(v) ? null : { value: Math.abs(v), sign: v < 0 ? 'neg' : null };
    let s = String(v).trim();
    if (!s) return null;
    let sign = null;
    if (/\bcr\.?$|\bcredit$/i.test(s)) sign = 'cr';
    else if (/\bdr\.?$|\bdebit$/i.test(s)) sign = 'dr';
    const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s.replace(/\s*(cr|dr)\.?$/i, ''));
    s = s.replace(/[^\d.]/g, '');
    if (!s || !/\d/.test(s)) return null;
    const value = parseFloat(s);
    if (isNaN(value)) return null;
    return { value, sign: sign || (neg ? 'neg' : null) };
  }

  const H = {
    date: /^(txn\.?|tran\.?|transaction|trans\.?|posting|book(ing)?)?\s*date$|^date$|^date\s*\(|^txn\s*date|^transaction\s*date/i,
    valueDate: /value/i,
    desc: /narration|description|particulars|remarks|details|merchant|transaction\s*info|^payee|^name$|^memo|^note/i,
    debit: /withdraw|debit|^dr\.?$|paid\s*out|money\s*out|^out$|spent/i,
    credit: /deposit|credit|^cr\.?$|paid\s*in|money\s*in|^in$|received/i,
    amount: /^amount|amt|^inr|^value$|transaction\s*amount/i,
    type: /^(dr\s*\/\s*cr|cr\s*\/\s*dr|type|debit\s*\/\s*credit|txn\s*type|transaction\s*type)$/i,
    balance: /balance/i,
    category: /^category$/i,
  };

  // Detect header row and column mapping in a 2D array.
  function detectColumns(rows) {
    for (let r = 0; r < Math.min(rows.length, 60); r++) {
      const cells = (rows[r] || []).map(c => String(c == null ? '' : c).replace(/\s+/g, ' ').trim());
      const lc = cells.map(c => c.toLowerCase());
      const hasDate = lc.some(c => /date/.test(c));
      const hasMoney = lc.some(c => /withdraw|debit|deposit|credit|amount|amt/.test(c));
      if (!hasDate || !hasMoney) continue;
      const map = { date: -1, desc: -1, debit: -1, credit: -1, amount: -1, type: -1, category: -1 };
      const used = new Set();
      const pick = (key, test, avoid) => {
        for (let i = 0; i < cells.length; i++) {
          if (used.has(i) || !cells[i]) continue;
          if (test.test(cells[i]) && !(avoid && avoid.test(cells[i]))) { map[key] = i; used.add(i); return; }
        }
      };
      cells.forEach((c, i) => { if (H.balance.test(c)) used.add(i); });
      pick('date', H.date, H.valueDate);
      if (map.date < 0) pick('date', /date/i);
      pick('type', H.type);
      pick('debit', H.debit);
      pick('credit', H.credit);
      pick('desc', H.desc);
      if (map.debit < 0 || map.credit < 0) pick('amount', H.amount);
      pick('category', H.category);
      if (map.desc < 0) {
        // longest text column in the next rows
        let best = -1, bestLen = 0;
        for (let i = 0; i < cells.length; i++) {
          if (used.has(i)) continue;
          let len = 0;
          for (let k = r + 1; k < Math.min(rows.length, r + 15); k++) len += String((rows[k] || [])[i] || '').length;
          if (len > bestLen) { bestLen = len; best = i; }
        }
        map.desc = best;
      }
      return { headerRow: r, headers: cells, map };
    }
    return null;
  }

  function rowsToTxns(rows, det) {
    const { headerRow, map } = det;
    const out = [];
    // sign convention for single amount columns: whichever sign is more common = spends
    if (map.amount >= 0 && map.type < 0) {
      let neg = 0, pos = 0;
      for (let r = headerRow + 1; r < rows.length; r++) {
        const a = parseAmount((rows[r] || [])[map.amount]);
        if (!a || !a.value) continue;
        if (a.sign === 'neg') neg++; else if (!a.sign) pos++;
      }
      det.negIsCredit = pos > neg;
    }
    for (let r = headerRow + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const date = parseDate(row[map.date]);
      if (!date) continue;
      const desc = String(row[map.desc] == null ? '' : row[map.desc]).replace(/\s+/g, ' ').trim();
      let amount = null, dir = 'out';
      if (map.debit >= 0 || map.credit >= 0) {
        const d = map.debit >= 0 ? parseAmount(row[map.debit]) : null;
        const c = map.credit >= 0 ? parseAmount(row[map.credit]) : null;
        if (d && d.value > 0) { amount = d.value; dir = 'out'; }
        else if (c && c.value > 0) { amount = c.value; dir = 'in'; }
      }
      if (amount == null && map.amount >= 0) {
        const a = parseAmount(row[map.amount]);
        if (a && a.value > 0) {
          amount = a.value;
          const t = map.type >= 0 ? String(row[map.type] || '').toLowerCase() : '';
          if (a.sign === 'cr' || /^(c|in$|credit|income|received|deposit)/.test(t)) dir = 'in';
          else if (a.sign === 'dr' || /^(d|out$|debit|expense|spent|withdraw)/.test(t)) dir = 'out';
          else if (a.sign === 'neg') dir = det.negIsCredit ? 'in' : 'out';
          else dir = det.negIsCredit ? 'out' : (neg0(det) ? 'in' : 'out');
        }
      }
      if (amount == null || amount === 0) continue;
      const cat = map.category >= 0 ? String(row[map.category] || '').trim() : '';
      out.push({ date, desc, amount, dir, categoryName: cat || null });
    }
    // If an amount-only file had negatives, decide sign convention: most rows are spends.
    return out;
  }

  function neg0(det) { return det.negIsCredit === false; }

  // CSV text -> 2D array (handles quotes)
  function parseCSV(text) {
    const rows = []; let row = [], cur = '', q = false;
    const delim = (text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : ',';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); rows.push(row); row = []; cur = '';
      } else cur += ch;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  // ---------- PDF ----------
  const AMT_TOKEN = /^-?₹?\s*\d{1,3}(?:,\d{2,3})*(?:\.\d{2})(?:\s*(?:cr|dr)\.?)?$|^-?₹?\s*\d+\.\d{2}(?:\s*(?:cr|dr)\.?)?$/i;
  const DATE_START = /^(\d{1,2}[\/\-. ](?:\d{1,2}|[A-Za-z]{3,9})[\/\-. ,]+'?\d{2,4}|\d{4}-\d{2}-\d{2}|[A-Za-z]{3}\s+\d{1,2},?\s+\d{4})/;

  async function pdfToLines(data, password) {
    const pdfjsLib = root.pdfjsLib;
    const doc = await pdfjsLib.getDocument({ data, password: password || undefined }).promise;
    const lines = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const items = tc.items.filter(it => it.str && it.str.trim()).map(it => ({ str: it.str.trim(), x: it.transform[4], y: it.transform[5], w: it.width || 0 }));
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      let cur = null;
      for (const it of items) {
        if (!cur || Math.abs(cur.y - it.y) > 3) { cur = { y: it.y, page: p, items: [] }; lines.push(cur); }
        cur.items.push(it);
      }
      lines.filter(l => l.page === p).forEach(l => l.items.sort((a, b) => a.x - b.x));
    }
    return lines;
  }

  function linesToTxns(lines) {
    const out = [];
    let cols = null; // x-centres of debit / credit / balance headers
    let prevBal = null, last = null, contLines = 0;
    for (const line of lines) {
      const text = line.items.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim();
      const lc = text.toLowerCase();
      // header row with column positions
      if (/(withdraw|debit)/.test(lc) && /(deposit|credit)/.test(lc) && /date/.test(lc)) {
        cols = {};
        for (const it of line.items) {
          const s = it.str.toLowerCase(), cx = it.x + it.w / 2;
          if (/withdraw|debit|\bdr\b/.test(s) && cols.debit == null) cols.debit = cx;
          else if (/deposit|credit|\bcr\b/.test(s) && cols.credit == null) cols.credit = cx;
          else if (/balance/.test(s) && cols.balance == null) cols.balance = cx;
        }
        continue;
      }
      const ob = lc.match(/opening balance[^\d]*([\d,]+\.\d{2})/);
      if (ob) { prevBal = parseFloat(ob[1].replace(/,/g, '')); continue; }

      const dm = text.match(DATE_START);
      const date = dm ? parseDate(dm[1]) : null;
      const amtItems = line.items.filter(i => AMT_TOKEN.test(i.str));
      if (date && amtItems.length) {
        // description = non-amount text after date (skip a second "value date")
        const words = [];
        let skippedDate = false;
        for (const it of line.items) {
          if (AMT_TOKEN.test(it.str)) continue;
          words.push(it.str);
        }
        let desc = words.join(' ').replace(/\s+/g, ' ').trim();
        desc = desc.replace(DATE_START, '').trim();
        const d2 = desc.match(DATE_START); if (d2 && desc.indexOf(d2[1]) < 3) desc = desc.replace(DATE_START, '').trim();
        desc = desc.replace(/^[-|:]+/, '').trim();

        let amountItem = amtItems[0], dir = null, bal = null;
        if (cols && (cols.debit != null || cols.credit != null)) {
          for (const it of amtItems) {
            const cx = it.x + it.w / 2;
            const cand = Object.entries(cols).filter(([, v]) => v != null).sort((a, b) => Math.abs(a[1] - cx) - Math.abs(b[1] - cx))[0];
            if (!cand) continue;
            if (cand[0] === 'balance') bal = parseAmount(it.str).value;
            else if (dir == null) { dir = cand[0] === 'credit' ? 'in' : 'out'; amountItem = it; }
          }
        } else if (amtItems.length >= 2) {
          amountItem = amtItems[amtItems.length - 2];
          bal = parseAmount(amtItems[amtItems.length - 1].str).value;
        }
        const a = parseAmount(amountItem.str);
        if (!a || !a.value) continue;
        if (dir == null) {
          if (a.sign === 'cr') dir = 'in';
          else if (a.sign === 'dr') dir = 'out';
          else if (prevBal != null && bal != null) {
            if (Math.abs(prevBal - a.value - bal) < 0.02) dir = 'out';
            else if (Math.abs(prevBal + a.value - bal) < 0.02) dir = 'in';
          }
          if (dir == null) dir = /\b(refund|reversal|cashback|salary|interest|credit|neft cr|imps cr|upi\/cr|by transfer)\b/i.test(desc) ? 'in' : 'out';
        }
        if (bal != null) prevBal = bal;
        last = { date, desc, amount: a.value, dir };
        out.push(last);
        contLines = 0;
      } else if (last && !date && !amtItems.length && contLines < 2 && text.length < 120 &&
        !/page \d|statement|balance|total|generated|customer|account|branch|ifsc|address|closing|opening|\bdate\b/i.test(text)) {
        last.desc = (last.desc + ' ' + text).trim();
        contLines++;
      } else {
        last = null;
      }
    }
    return out;
  }

  // Make UPI / POS narrations readable: "UPI/DR/4123/SWIGGY LTD/YESB/swiggy@ybl/Pay" -> "Swiggy Ltd"
  const NOISE = /^(upi|dr|cr|p2m|p2a|upiintent|payment|pay|paid|collect|mb|imps|neft|rtgs|ib|pos|ecom|ach|nach|txn|ref|inb|mmt|bil|onl|vps|vin|ipay|pci|purchase|transfer|to|from|by|via|sent|using|upi ref no|na|d|c|ltd|limited|pvt|private|india|in|thank|you|received|ref|no|neft cr|cr-|neft dr|trf|tfr|bank|by transfer|to transfer|transfer to|transfer from|debit|credit|charges?)$/i;
  const BANKS = /^(yesb|hdfc|hdfcbank|icic|icici|sbin|sbi|utib|axis|kkbk|kotak|paytm|ybl|ibl|axl|okaxis|oksbi|okhdfcbank|okicici|apl|pthdfc|ptsbi|ptyes|ptaxis|barb|pnb|punb|cnrb|ubin|idfb|idfc|indb|aubl|fdrl|rbl|ratn|citi|scbl|hsbc|bkid|ioba|mahb|ucba|jsfb|esfb|airp)$/i;
  function cleanNarration(raw) {
    let t = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!t) return 'Transaction';
    const parts = t.split(/[\/\-:|*]+/).map(p => p.split(/\s+/)
      .filter(w => w && !NOISE.test(w) && !BANKS.test(w) && !/\d{4,}/.test(w) && !/x{3,}/i.test(w) && !/@/.test(w) && !/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(w))
      .join(' ').trim())
      .filter(p => p && /[a-z]{3,}/i.test(p));
    if (parts.length) t = parts[0];
    t = t.replace(/\s+/g, ' ').trim();
    if (t.length > 40) t = t.slice(0, 40).trim() + '…';
    if (t === t.toUpperCase()) t = t.toLowerCase().replace(/(^|[\s(&.])[a-z]/g, c => c.toUpperCase());
    return t || 'Transaction';
  }

  async function parseFile(file, opts) {
    opts = opts || {};
    const name = file.name.toLowerCase();
    if (name.endsWith('.pdf')) {
      const buf = new Uint8Array(await file.arrayBuffer());
      const lines = await pdfToLines(buf, opts.password);
      const txns = linesToTxns(lines);
      return { kind: 'pdf', txns, lineCount: lines.length };
    }
    let rows;
    if (name.endsWith('.csv') || name.endsWith('.txt') || name.endsWith('.tsv')) {
      rows = parseCSV(await file.text());
    } else {
      const XLSX = root.XLSX;
      const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array', cellDates: true, password: opts.password || undefined });
      rows = [];
      // use the sheet with the most rows
      let best = null;
      for (const sn of wb.SheetNames) {
        const r = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: '' });
        if (!best || r.length > best.length) best = r;
      }
      rows = best || [];
    }
    const det = detectColumns(rows);
    if (!det) return { kind: 'table', rows, det: null, txns: [] };
    return { kind: 'table', rows, det, txns: rowsToTxns(rows, det) };
  }

  const api = { parseFile, parseCSV, detectColumns, rowsToTxns, linesToTxns, parseDate, parseAmount, cleanNarration };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Statement = api;
})(typeof window !== 'undefined' ? window : globalThis);
