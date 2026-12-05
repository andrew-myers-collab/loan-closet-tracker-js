"use strict";
// Rules for the loan closet. Every state change goes through this file.
const fs = require("node:fs");
const path = require("node:path");
const config = require("./config");
const { addDays, daysBetween, shortDate, longDate } = require("./dates");

const STATES = ["ready", "on_loan", "needs_cleaning", "needs_inspection",
  "needs_repair", "retired"];

// The only moves an item can make. "ready" appears only after needs_inspection.
const ALLOWED = {
  ready: ["on_loan", "retired"],
  on_loan: ["needs_cleaning", "needs_repair"],
  needs_cleaning: ["needs_inspection", "retired"],
  needs_inspection: ["ready", "needs_repair", "retired"],
  needs_repair: ["needs_cleaning", "retired"],
  retired: [],
};

// Words for messages ("W-001 is waiting for cleaning").
const STATE_WORDS = {
  ready: "ready",
  on_loan: "out on loan",
  needs_cleaning: "waiting for cleaning",
  needs_inspection: "waiting for inspection",
  needs_repair: "waiting for repair",
  retired: "retired",
};
// Words for the status lines.
const COUNT_WORDS = { ...STATE_WORDS, on_loan: "on loan" };

const BORROWER_RE = /^[A-Z]-?\d{3,6}$/;

// A rule blocked the action. exitCode 1 = rule, 2 = unknown item.
class RuleError extends Error {
  constructor(code, text, exitCode = 1) {
    super(`${text} (${code})`);
    this.code = code;
    this.text = text;
    this.exitCode = exitCode;
  }
}

// A bad value from the caller. The command line gives exit code 2.
class UsageError extends Error {}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const checklists = JSON.parse(
  fs.readFileSync(path.join(__dirname, "checklists.json"), "utf8"));
const hasCategory = (name) => Object.hasOwn(checklists, name);
const knownList = () => Object.keys(checklists).join(", ");

function emptyData() {
  return { items: [], loans: [], steps: [], events: [] };
}

// The closet: four lists, kept in memory and saved to one JSON file.
class Closet {
  constructor(data = emptyData()) {
    this.data = data;
  }

  // Load a closet file. An empty file counts as a new closet.
  static load(file) {
    const text = fs.readFileSync(file, "utf8");
    if (!text.trim()) return new Closet();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new UsageError(`${file} is not a closet file`);
    }
    const ok = data && ["items", "loans", "steps", "events"]
      .every((k) => Array.isArray(data[k]));
    if (!ok) throw new UsageError(`${file} is not a closet file`);
    return new Closet(data);
  }

  // Write to a temp file, then rename, so a crash never leaves half a file.
  save(file) {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1) + "\n");
    fs.renameSync(tmp, file);
  }

  // Run fn as one unit. If it throws, restore every list.
  tx(fn) {
    const before = structuredClone(this.data);
    try {
      return fn();
    } catch (err) {
      this.data = before;
      throw err;
    }
  }

  logEvent(today, itemId, fromState, toState, detail) {
    const { events } = this.data;
    events.push({ event_id: events.length + 1, ts: today, item_id: itemId,
      from_state: fromState, to_state: toState, detail });
  }

  getItem(itemId) {
    const item = this.data.items.find((i) => i.item_id === itemId);
    if (!item) throw new RuleError("CLO004", `${itemId} is not in the closet.`, 2);
    return item;
  }

  // Change state and write the event. Call inside tx().
  move(today, item, toState, detail) {
    const from = item.state;
    if (!ALLOWED[from].includes(toState)) {
      throw new RuleError("CLO008",
        `${item.item_id} is ${STATE_WORDS[from]}, so this action is not allowed.`);
    }
    item.state = toState;
    this.logEvent(today, item.item_id, from, toState, detail);
  }

  // The return that the current cleaning belongs to (null = intake).
  cycle(itemId) {
    const ids = this.data.loans.filter((l) => l.item_id === itemId).map((l) => l.loan_id);
    return ids.length ? Math.max(...ids) : null;
  }

  doneNames(itemId, kind) {
    const cycle = this.cycle(itemId);
    return new Set(this.data.steps
      .filter((s) => s.item_id === itemId && s.kind === kind && s.loan_id === cycle)
      .map((s) => s.name));
  }

  addStep(today, itemId, cycle, kind, name) {
    const { steps } = this.data;
    steps.push({ step_id: steps.length + 1, item_id: itemId, loan_id: cycle,
      kind, name, done_date: today });
  }

  // Text such as "2 of 4 steps done" for the current cleaning.
  progress(itemId) {
    const need = checklists[this.getItem(itemId).category].clean;
    const done = this.doneNames(itemId, "clean");
    return `${need.filter((s) => done.has(s)).length} of ${need.length} steps done`;
  }

  // ---------- actions ----------

  add(today, itemId, category, note = "") {
    if (!hasCategory(category)) {
      throw new RuleError("CLO004",
        `'${category}' is not a known category. Known: ${knownList()}.`, 2);
    }
    this.tx(() => {
      if (this.data.items.some((i) => i.item_id === itemId)) {
        throw new RuleError("CLO008", `${itemId} is already in the closet.`);
      }
      // A new item must be cleaned and inspected like any returned item.
      this.data.items.push({ item_id: itemId, category, note, state: "needs_cleaning" });
      this.logEvent(today, itemId, null, "needs_cleaning",
        `added to the closet as ${category}`);
    });
  }

  // Returns the due date.
  checkout(today, itemId, borrower, days = config.LOAN_DAYS) {
    if (days < 1) throw new UsageError("days must be 1 or more");
    const item = this.getItem(itemId);
    if (item.state !== "ready") {
      throw new RuleError("CLO001", `${itemId} is ${STATE_WORDS[item.state]}.`);
    }
    if (!BORROWER_RE.test(borrower)) {
      throw new RuleError("CLO007", "A borrower code looks like B-017: one letter, "
        + "an optional dash, then 3 to 6 digits.");
    }
    const due = addDays(today, days);
    this.tx(() => {
      const { loans } = this.data;
      loans.push({ loan_id: loans.length + 1, item_id: itemId, borrower,
        out_date: today, due_date: due, back_date: null });
      this.move(today, item, "on_loan", `lent to ${borrower}, due ${shortDate(due)}`);
    });
    return due;
  }

  // Returns the new state.
  returnItem(today, itemId, condition = "ok") {
    if (condition !== "ok" && condition !== "damaged") {
      throw new UsageError("condition must be ok or damaged");
    }
    const item = this.getItem(itemId);
    if (item.state !== "on_loan") {
      throw new RuleError("CLO003", `${itemId} is not out on loan `
        + `(it is ${STATE_WORDS[item.state]}).`);
    }
    this.tx(() => {
      const loan = this.data.loans.find((l) => l.item_id === itemId && l.back_date === null);
      loan.back_date = today;
      if (condition === "damaged") {
        this.move(today, item, "needs_repair", `returned by ${loan.borrower}, damaged`);
      } else {
        this.move(today, item, "needs_cleaning", `returned by ${loan.borrower}`);
      }
    });
    return item.state;
  }

  // Match step names to the checklist, ignoring case and outer spaces.
  checkNames(item, names) {
    const valid = checklists[item.category].clean;
    return names.map((n) => {
      const found = valid.find((v) => v.toLowerCase() === n.trim().toLowerCase());
      if (found === undefined) {
        throw new RuleError("CLO006", `'${n.trim()}' is not a cleaning step for `
          + `${item.category}. Valid steps: ${valid.join("; ")}.`);
      }
      return found;
    });
  }

  // Record cleaning steps. Returns { added, done, total, state }.
  clean(today, itemId, names) {
    const item = this.getItem(itemId);
    const wanted = this.checkNames(item, names);
    if (item.state !== "needs_cleaning") {
      throw new RuleError("CLO008", `${itemId} is ${STATE_WORDS[item.state]}, `
        + "so no cleaning steps are due.");
    }
    const need = checklists[item.category].clean;
    let added = 0;
    let have;
    this.tx(() => {
      const cycle = this.cycle(itemId);
      have = this.doneNames(itemId, "clean");
      for (const n of wanted) {
        if (have.has(n)) continue; // a repeated step is ignored
        this.addStep(today, itemId, cycle, "clean", n);
        have.add(n);
        added += 1;
      }
      if (need.every((s) => have.has(s))) {
        this.move(today, item, "needs_inspection", "all cleaning steps done");
      }
    });
    return { added, done: need.filter((s) => have.has(s)).length,
      total: need.length, state: item.state };
  }

  // Return [{ step, done }] for the current cleaning.
  cleanList(itemId) {
    const item = this.getItem(itemId);
    const done = this.doneNames(itemId, "clean");
    return checklists[item.category].clean.map((step) => ({ step, done: done.has(step) }));
  }

  inspect(today, itemId, passed, reason = "") {
    if (!passed && !(reason || "").trim()) {
      throw new UsageError("a failed inspection needs a reason");
    }
    const item = this.getItem(itemId);
    if (item.state === "needs_cleaning" || item.state === "needs_inspection") {
      const need = checklists[item.category].clean;
      const have = this.doneNames(itemId, "clean");
      const missing = need.filter((s) => !have.has(s));
      if (missing.length) {
        throw new RuleError("CLO002", `${itemId} cannot be inspected yet: `
          + `${need.length - missing.length} of ${need.length} cleaning steps are done. `
          + `Still to do: ${missing.join("; ")}.`);
      }
    }
    if (item.state !== "needs_inspection") {
      throw new RuleError("CLO008", `${itemId} is ${STATE_WORDS[item.state]}, `
        + "so it cannot be inspected now.");
    }
    this.tx(() => {
      if (passed) {
        const cycle = this.cycle(itemId);
        const have = this.doneNames(itemId, "inspect");
        for (const n of checklists[item.category].inspect) {
          if (!have.has(n)) this.addStep(today, itemId, cycle, "inspect", n);
        }
        this.move(today, item, "ready", "inspection passed");
      } else {
        this.move(today, item, "needs_repair", `inspection failed: ${reason.trim()}`);
      }
    });
    return item.state;
  }

  repair(today, itemId) {
    const item = this.getItem(itemId);
    if (item.state !== "needs_repair") {
      throw new RuleError("CLO008", `${itemId} is ${STATE_WORDS[item.state]}, `
        + "so there is no repair to record.");
    }
    this.tx(() => {
      this.move(today, item, "needs_cleaning", "repair done");
      const have = this.doneNames(itemId, "clean");
      // After a failed inspection the cleaning is already done.
      if (checklists[item.category].clean.every((s) => have.has(s))) {
        this.move(today, item, "needs_inspection", "all cleaning steps done");
      }
    });
    return item.state;
  }

  retire(today, itemId, reason) {
    if (!(reason || "").trim()) throw new UsageError("a reason is needed");
    const item = this.getItem(itemId);
    if (item.state === "on_loan") {
      throw new RuleError("CLO005", `${itemId} is out on loan. Take it back first.`);
    }
    if (item.state === "retired") {
      throw new RuleError("CLO008", `${itemId} is already retired.`);
    }
    this.tx(() => this.move(today, item, "retired", `retired: ${reason.trim()}`));
  }

  // ---------- reports ----------

  // Return { category: { state: count } }.
  stateCounts(category) {
    const out = {};
    for (const item of this.data.items) {
      if (category && item.category !== category) continue;
      const row = (out[item.category] ??= {});
      row[item.state] = (row[item.state] ?? 0) + 1;
    }
    return out;
  }

  checkCategory(category) {
    if (category && !hasCategory(category)) {
      throw new RuleError("CLO004",
        `'${category}' is not a known category. Known: ${knownList()}.`, 2);
    }
  }

  // Open loans past due, oldest due date first.
  overdueLoans(today, category) {
    this.checkCategory(category);
    const catOf = new Map(this.data.items.map((i) => [i.item_id, i.category]));
    return this.data.loans
      .filter((l) => l.back_date === null && l.due_date < today
        && (!category || catOf.get(l.item_id) === category))
      .sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1
        : a.loan_id - b.loan_id))
      .map((l) => ({ item_id: l.item_id, borrower: l.borrower, due_date: l.due_date,
        days_overdue: daysBetween(l.due_date, today) }));
  }

  overdueSummary(today, category) {
    const rows = this.overdueLoans(today, category);
    if (!rows.length) return "Overdue: none.";
    return "Overdue: " + rows.map((r) =>
      `${r.item_id} with ${r.borrower}, ${plural(r.days_overdue, "day")}.`).join(" ");
  }

  statusLines(today, category) {
    this.checkCategory(category);
    const counts = this.stateCounts(category);
    const lines = [`Loan closet, today ${longDate(today)}`];
    // Categories appear in the order of checklists.json.
    const known = Object.keys(checklists);
    const cats = category ? [category]
      : [...known.filter((c) => c in counts),
        ...Object.keys(counts).filter((c) => !known.includes(c)).sort()];
    for (const cat of cats) {
      const c = counts[cat];
      if (!c) {
        lines.push(`${cat}: no items`);
        continue;
      }
      lines.push(`${cat}: ` + STATES.filter((s) => c[s])
        .map((s) => `${c[s]} ${COUNT_WORDS[s]}`).join(", "));
    }
    lines.push(this.overdueSummary(today, category));
    const waiting = [["needs_cleaning", "Waiting for cleaning"],
      ["needs_inspection", "Waiting for inspection"],
      ["needs_repair", "Waiting for repair"]];
    for (const [state, label] of waiting) {
      let ids = this.data.items
        .filter((i) => i.state === state && (!category || i.category === category))
        .map((i) => i.item_id)
        .sort();
      if (!ids.length) continue;
      if (state === "needs_cleaning") ids = ids.map((i) => `${i} (${this.progress(i)})`);
      lines.push(`${label}: ${ids.join(", ")}.`);
    }
    return lines;
  }

  historyLines(itemId) {
    this.getItem(itemId);
    return this.data.events
      .filter((e) => e.item_id === itemId)
      .sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : a.event_id - b.event_id))
      .map((e) => `${shortDate(e.ts)}: ${e.detail}`);
  }

  // Return the three CSV files as { name: text }. Lines end with CRLF.
  exportFiles(withBorrowers = false) {
    const quote = (v) => {
      const s = v === null || v === undefined ? "" : String(v);
      return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    };
    const csv = (header, rows) =>
      [header, ...rows].map((r) => r.map(quote).join(",") + "\r\n").join("");
    const { items, loans, events } = this.data;
    const codes = [...new Set(loans.map((l) => l.borrower))];
    const loanCols = ["loan_id", "item_id", ...(withBorrowers ? ["borrower"] : []),
      "out_date", "due_date", "back_date"];
    const byId = (a, b) => (a.item_id < b.item_id ? -1 : a.item_id > b.item_id ? 1 : 0);
    return {
      "items.csv": csv(["item_id", "category", "note", "state"],
        [...items].sort(byId).map((i) => [i.item_id, i.category, i.note, i.state])),
      "loans.csv": csv(loanCols, loans.map((l) => loanCols.map((c) => l[c] ?? ""))),
      "events.csv": csv(["event_id", "ts", "item_id", "from_state", "to_state", "detail"],
        events.map((e) => {
          let detail = e.detail;
          if (!withBorrowers) {
            for (const c of codes) detail = detail.replaceAll(c, "(borrower)");
          }
          return [e.event_id, e.ts, e.item_id, e.from_state ?? "", e.to_state, detail];
        })),
    };
  }
}

module.exports = {
  Closet, RuleError, UsageError, STATES, ALLOWED, STATE_WORDS, COUNT_WORDS,
  checklists, plural,
};
