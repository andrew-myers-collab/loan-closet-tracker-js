"use strict";
// Command line for the loan closet. Output is plain words.
const fs = require("node:fs");
const path = require("node:path");
const config = require("./config");
const { Closet, RuleError, UsageError, plural } = require("./core");
const { shortDate, realToday } = require("./dates");
const { parseArgs, ArgError, HelpRequest, USAGE } = require("./args");
const sample = require("./sample");

// Commands that change the closet file.
const WRITES = new Set(["init", "add", "checkout", "return", "clean", "inspect",
  "repair", "retire"]);

function runDemo(out) {
  const closet = new Closet();
  sample.build(closet);
  for (const line of sample.demoLines(closet)) out(line);
}

function dispatch(a, closet, today, out) {
  switch (a.command) {
    case "init":
      out(`Closet file ready: ${a.db}`);
      break;
    case "add":
      closet.add(today, a.itemId, a.category, a.note ?? "");
      out(`Added ${a.itemId} (${a.category}). `
        + "It needs cleaning and inspection before it can go out.");
      break;
    case "checkout": {
      const due = closet.checkout(today, a.itemId, a.borrower, a.days);
      out(`${a.itemId} is lent to ${a.borrower}, due ${shortDate(due)}.`);
      break;
    }
    case "return":
      if (closet.returnItem(today, a.itemId, a.condition ?? "ok") === "needs_repair") {
        out(`${a.itemId} is back. It needs repair, then cleaning.`);
      } else {
        out(`${a.itemId} is back. It now needs cleaning.`);
      }
      break;
    case "clean":
      if (a.list) {
        for (const { step, done } of closet.cleanList(a.itemId)) {
          out(`[${done ? "x" : " "}] ${step}`);
        }
      } else {
        const names = a.done.split(",").filter((n) => n.trim());
        const r = closet.clean(today, a.itemId, names);
        out(`Recorded ${plural(r.added, "new step")}. ${r.done} of ${r.total} steps done.`);
        if (r.state === "needs_inspection") {
          out(`All cleaning steps are done. ${a.itemId} now needs inspection.`);
        }
      }
      break;
    case "inspect":
      if (a.passed) {
        closet.inspect(today, a.itemId, true);
        out(`${a.itemId} passed inspection and is ready to lend.`);
      } else {
        closet.inspect(today, a.itemId, false, a.reason);
        out(`${a.itemId} failed inspection. It needs repair.`);
      }
      break;
    case "repair": {
      const state = closet.repair(today, a.itemId);
      out(`Repair recorded. ${a.itemId} now needs `
        + `${state === "needs_inspection" ? "inspection." : "cleaning."}`);
      break;
    }
    case "retire":
      closet.retire(today, a.itemId, a.reason);
      out(`${a.itemId} is retired.`);
      break;
    case "status":
      closet.statusLines(today, a.category).forEach(out);
      break;
    case "overdue": {
      const rows = closet.overdueLoans(today);
      if (!rows.length) out("Nothing is overdue.");
      for (const r of rows) {
        out(`${r.item_id} with ${r.borrower}: due ${shortDate(r.due_date)}, `
          + `${plural(r.days_overdue, "day")} overdue`);
      }
      break;
    }
    case "history": {
      const lines = closet.historyLines(a.itemId);
      if (lines.length) lines.forEach(out);
      else out("No history yet.");
      break;
    }
    case "export": {
      fs.mkdirSync(a.out, { recursive: true });
      const files = closet.exportFiles(Boolean(a.withBorrowers));
      for (const [name, text] of Object.entries(files)) {
        fs.writeFileSync(path.join(a.out, name), text);
      }
      out(`Wrote items.csv, loans.csv and events.csv to ${a.out}.`);
      break;
    }
    default:
      throw new Error(`no handler for ${a.command}`);
  }
}

// Run one command line. Returns { code, out, err } and prints nothing itself.
function run(argv) {
  let stdout = "";
  let stderr = "";
  const out = (line) => { stdout += line + "\n"; };
  const err = (line) => { stderr += line + "\n"; };
  const done = (code) => ({ code, out: stdout, err: stderr });

  let a;
  try {
    a = parseArgs(argv);
  } catch (e) {
    if (e instanceof HelpRequest) {
      out(USAGE.trimEnd());
      return done(0);
    }
    if (e instanceof ArgError) {
      err(USAGE.split("\n")[0]);
      err(`loancloset: error: ${e.message}`);
      return done(2);
    }
    throw e;
  }
  a.db = a.db ?? config.DEFAULT_DB;
  // These checks mirror what the parser cannot express.
  if (a.command === "inspect" && a.fail && !(a.reason || "").trim()) {
    err("A failed inspection needs --reason TEXT.");
    return done(2);
  }
  if (a.command === "demo") {
    runDemo(out);
    return done(0);
  }
  if (a.command !== "init" && !fs.existsSync(a.db)) {
    err(`There is no closet file named ${a.db}. Run 'loancloset init' first.`);
    return done(2);
  }
  try {
    const closet = fs.existsSync(a.db) ? Closet.load(a.db) : new Closet();
    dispatch(a, closet, a.today ?? realToday(), out);
    if (WRITES.has(a.command)) closet.save(a.db);
    return done(0);
  } catch (e) {
    if (e instanceof RuleError) {
      err(e.message);
      return done(e.exitCode);
    }
    if (e instanceof UsageError) {
      err(`Cannot do that: ${e.message}.`);
      return done(2);
    }
    if (typeof e.code === "string" && e.syscall) { // a file problem
      err(`Cannot do that: ${e.message}.`);
      return done(2);
    }
    throw e;
  }
}

module.exports = { run };
