# Spendwise — Feature checklist

Living roadmap. Tick items as they ship. Based on `spendwise-feature-research.md` (benchmarks: YNAB, Monarch, Copilot, Simplifi, Rocket Money, Splitwise, INDmoney, Jar, etc.).

Effort: 🟢 easy · 🟡 moderate · 🔴 not feasible on a static GitHub Pages app

_Last updated: 1 Dec 2026 (evening)_

**Two versions:** the main app runs inside Claude (assistant, sync, dictation). The GitHub Pages copy is a backup that keeps data on the device only.

## ✅ Shipped

- [x] Voice dictation, several entries per sentence (amounts like 2.5k / two thousand; dates like yesterday / last Friday / 25th Nov; card / UPI / cash)
- [x] Typed / pasted entry using the same parser, with an editable check-and-save step
- [x] Income logging (salary, refunds, cashback) with In / Out toggle
- [x] ~24 categories with keyword auto-classification
- [x] Learned rules from corrections + manual rules + custom categories
- [x] Statement import: PDF (incl. password-protected), CSV, XLS, XLSX; multiple files; column auto-detect + manual mapping
- [x] Duplicate detection on import
- [x] UPI / POS narration clean-up ("UPI-SWIGGY-…" → "Swiggy")
- [x] Recurring entries: every month, on the Nth, 1st / last working day, weekly, yearly, daily; back-fills missed entries; pause / edit / stop
- [x] Pots for investments, vacations, big purchases, emergency fund: target, date, ₹/month needed, add / take out, history
- [x] "Put 5000 into Bali trip" by voice
- [x] Home: spent, money in, set aside, left over; category donut; 6-month trend; recent
- [x] Activity: search and filter by month / category / in-out; edit / delete with undo
- [x] Transfers category excluded from totals (ignore-from-budget)
- [x] Local-only storage; JSON backup / restore; CSV export; CSV template for bulk add
- [x] Installable PWA, dark mode, ₹ lakh formatting
- [x] **Ask Spendwise** (Claude-hosted version): Opus assistant on your own Claude plan, with tools for monthly totals, transaction search, recurring, repeat-payment detection, pots and forecast; quick prompts; voice questions
- [x] Cash-flow forecast for 6 months (recurring on exact dates + 3-month average + pot targets), works in both versions
- [x] Claude dictation for the mic and Claude downloads for backups (hosted version)
- [x] Phone ↔ laptop sync through your Claude account (hosted version)

## 🔜 Phase 2 — the smart layer

- [ ] 🟢 Save column mapping per bank so repeat imports need no fixing
- [ ] 🟢 Detect recurring spends in existing history (subscriptions, EMIs) → one tap to make them recurring _(the assistant can already find them; a one-tap button is still to do)_
- [ ] 🟢 Subscription price-increase alert
- [ ] 🟢 Safe-to-spend: income − bills − recurring − pot contributions = left this month, plus ₹/day
- [ ] 🟢 Category budgets with rollover of unspent amount
- [ ] 🟢 Alerts: near / over a category limit, unusually large transaction
- [ ] 🟢 Paste-SMS / bank-alert parser (HDFC, ICICI, SBI, Axis, Kotak, UPI apps)
- [ ] 🟡 Android share target: share an SMS or notification text straight into Spendwise
- [ ] 🟡 iPhone Shortcut: bank SMS → Spendwise automatically (see notes below)
- [ ] 🟢 Tags (#goa-trip, #reimbursable)
- [ ] 🟢 Split one transaction across categories
- [ ] 🟢 Accounts / wallets (bank, credit card, cash, UPI Lite) with balances
- [ ] 🟡 Link a refund to the original purchase
- [x] 🟢 Upcoming list: recurring entries due in the next 30 days (Ask tab). Full calendar view still to do
- [ ] 🟡 Reminders for upcoming bills (browser notifications, where supported)

## 🧭 Phase 3 — planning & differentiation

- [x] 🟡 Projected cash flow (next 3–12 months) with shortfall warning
- [ ] 🟡 What-if scenarios (cut dining 20%, add a ₹15k EMI)
- [ ] 🟢 Net-worth tracker: bank, FD, MF, stocks, EPF / PPF, gold, property − loans / card dues
- [ ] 🟡 Live MF NAVs for net worth
- [ ] 🟢 Debt payoff planner + EMI calculator
- [ ] 🟢 Emergency fund shown as "months of expenses covered"
- [ ] 🟢 Round-up savings pot (virtual, like Jar)
- [ ] 🟢 50/30/20 budget preset; zero-based option
- [ ] 🟡 Splitwise-style splitting: groups, equal / % / exact shares, settle-up
- [ ] 🟢 IOU ledger (owed to me / I owe) + UPI pay links
- [x] 🟡 Ask questions about your spending ("groceries vs last year?")
- [x] 🟡 Monthly written review with 2–3 suggestions
- [ ] 🟡 Receipt photo → amount / merchant (in-browser OCR)
- [ ] 🟡 Tax report (80C investments, medical, rent receipts)
- [ ] 🟡 Multi-currency entries for travel
- [ ] 🟡 Custom reports + PDF export
- [ ] 🟢 Calendar heat-map of spend days; month-over-month / year-over-year category comparison

## 🔒 Trust & habits

- [ ] 🟢 App lock (PIN / Face ID / fingerprint via WebAuthn)
- [x] 🟡 Sync between phone and laptop (Claude-hosted version: private storage in your Claude account)
- [ ] 🟢 Logging streaks, no-spend days, monthly challenges
- [ ] 🟢 Daily / weekly "log your spends" nudge

## 🚫 Not feasible here

- [ ] 🔴 Reading SMS automatically from inside the web app (browsers don't allow it; see notes)
- [ ] 🔴 Account Aggregator bank sync (needs a regulated FIU / TSP integration)
- [ ] 🔴 Credit score monitoring
- [ ] 🔴 Bill negotiation / cancellation service

---

### Notes: SMS capture

A web page can't read your SMS inbox on Android or iPhone. Browsers give websites no access to messages (the only SMS feature reads a single one-time code on Android). What does work:

1. **Paste** — copy the bank SMS, paste it into Spendwise, and it gets parsed. Works everywhere.
2. **Share into the app (Android)** — once Spendwise is installed to the home screen, it can register as a share target: long-press the SMS → Share → Spendwise. Not supported on iPhone.
3. **Automation** — an iPhone Shortcuts automation, or Tasker / MacroDroid on Android, can watch for bank SMS and open Spendwise with the text, which it then parses. Needs a one-time setup on the phone.
