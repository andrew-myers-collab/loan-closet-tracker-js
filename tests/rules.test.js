"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Closet, T0, steps, readyItem, state } = require("./helpers");
const { RuleError, UsageError, STATES, ALLOWED } = require("../src/core");
const { addDays, daysBetween, isIsoDate } = require("../src/dates");

// Return the rule code that fn throws, or null when it does not throw a RuleError.
function codeOf(fn) {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleError) return e.code;
    throw e;
  }
  return null;
}

// Bring an item back from a loan so it needs cleaning.
function returned(closet, id = "W-001") {
  readyItem(closet, id);
  closet.checkout(T0, id, "B-017");
  closet.returnItem(T0, id);
}

test("CLO001 fires: checkout of an item that is not ready", () => {
  const c = new Closet();
  c.add(T0, "W-001", "walker");
  assert.equal(codeOf(() => c.checkout(T0, "W-001", "B-017")), "CLO001");
  readyItem(c, "W-002");
  c.checkout(T0, "W-002", "B-017");
  assert.equal(codeOf(() => c.checkout(T0, "W-002", "B-018")), "CLO001");
});

test("CLO001 does not fire: checkout of a ready item sets the due date", () => {
  const c = new Closet();
  readyItem(c);
  assert.equal(c.checkout(T0, "W-001", "B-017"), "2026-05-01");
  assert.equal(state(c, "W-001"), "on_loan");
});

test("CLO002 fires: inspection before all cleaning steps are done", () => {
  const c = new Closet();
  c.add(T0, "W-001", "walker");
  c.clean(T0, "W-001", ["dry"]);
  assert.equal(codeOf(() => c.inspect(T0, "W-001", true)), "CLO002");
});

test("CLO002 does not fire: inspection after all cleaning steps", () => {
  const c = new Closet();
  c.add(T0, "W-001", "walker");
  c.clean(T0, "W-001", steps());
  assert.equal(c.inspect(T0, "W-001", true), "ready");
});

test("CLO002 message lists the steps still to do", () => {
  const c = new Closet();
  c.add(T0, "W-001", "walker");
  c.clean(T0, "W-001", ["wipe grips"]);
  assert.throws(() => c.inspect(T0, "W-001", true), /1 of 4 cleaning steps are done\. Still to do: wipe frame and handles; wipe feet and wheels; dry\./);
});

test("CLO003 fires: return of an item that is not on loan", () => {
  const c = new Closet();
  readyItem(c);
  assert.equal(codeOf(() => c.returnItem(T0, "W-001")), "CLO003");
});

test("CLO003 does not fire: return of an item on loan", () => {
  const c = new Closet();
  readyItem(c);
  c.checkout(T0, "W-001", "B-017");
  assert.equal(c.returnItem(T0, "W-001"), "needs_cleaning");
});

test("CLO004 fires: unknown item gives exit code 2, unknown category too", () => {
  const c = new Closet();
  assert.throws(() => c.getItem("NOPE"), (e) => e.code === "CLO004" && e.exitCode === 2);
  assert.throws(() => c.add(T0, "X-1", "sofa"), (e) => e.code === "CLO004" && e.exitCode === 2);
  assert.throws(() => c.statusLines(T0, "sofa"), (e) => e.code === "CLO004");
  assert.throws(() => c.add(T0, "X-1", "constructor"), (e) => e.code === "CLO004");
});

test("CLO004 does not fire: a known category and a known item", () => {
  const c = new Closet();
  c.add(T0, "W-001", "walker");
  assert.equal(c.getItem("W-001").category, "walker");
  assert.doesNotThrow(() => c.statusLines(T0, "walker"));
});

test("CLO005 fires: retire while on loan", () => {
  const c = new Closet();
  readyItem(c);
  c.checkout(T0, "W-001", "B-017");
  assert.equal(codeOf(() => c.retire(T0, "W-001", "worn")), "CLO005");
});

test("CLO005 does not fire: retire when ready; the event keeps the reason", () => {
  const c = new Closet();
  readyItem(c);
  c.retire(T0, "W-001", "  worn out ");
  assert.equal(state(c, "W-001"), "retired");
  assert.ok(c.historyLines("W-001").includes("Mar 02: retired: worn out"));
});

test("CLO006 fires: unknown step lists the valid steps", () => {
  const c = new Closet();
  c.add(T0, "W-001", "walker");
  assert.throws(() => c.clean(T0, "W-001", ["polish"]),
    (e) => e.code === "CLO006" && /Valid steps: wipe frame and handles; wipe grips/.test(e.message));
});

test("CLO006 does not fire: step names ignore case and outer spaces; repeats are ignored", () => {
  const c = new Closet();
  c.add(T0, "W-001", "walker");
  const r = c.clean(T0, "W-001", [" DRY ", "dry", "Wipe Grips"]);
  assert.deepEqual([r.added, r.done, r.total, r.state], [2, 2, 4, "needs_cleaning"]);
});

test("CLO007 fires: bad borrower codes", () => {
  const c = new Closet();
  readyItem(c);
  for (const bad of ["bad", "B-12", "B-1234567", "b-017", "BB-017", "B-017 ", ""]) {
    assert.equal(codeOf(() => c.checkout(T0, "W-001", bad)), "CLO007", bad);
  }
});

test("CLO007 does not fire: good borrower codes", () => {
  for (const good of ["B-017", "B017", "Z-123456"]) {
    const c = new Closet();
    readyItem(c);
    assert.doesNotThrow(() => c.checkout(T0, "W-001", good), good);
  }
});

test("CLO008 fires: add twice, clean a ready item, repair a ready item, inspect a ready item", () => {
  const c = new Closet();
  readyItem(c);
  assert.equal(codeOf(() => c.add(T0, "W-001", "walker")), "CLO008");
  assert.equal(codeOf(() => c.clean(T0, "W-001", ["dry"])), "CLO008");
  assert.equal(codeOf(() => c.repair(T0, "W-001")), "CLO008");
  assert.equal(codeOf(() => c.inspect(T0, "W-001", true)), "CLO008");
});

test("CLO008 fires: retire twice", () => {
  const c = new Closet();
  readyItem(c);
  c.retire(T0, "W-001", "x");
  assert.equal(codeOf(() => c.retire(T0, "W-001", "y")), "CLO008");
});

test("cleaning steps belong to one return; steps of an earlier return do not count", () => {
  const c = new Closet();
  returned(c);
  assert.deepEqual(c.cleanList("W-001").map((s) => s.done), [false, false, false, false]);
  assert.equal(codeOf(() => c.inspect(T0, "W-001", true)), "CLO002");
});

test("a new item must be cleaned and inspected like a returned item", () => {
  const c = new Closet();
  c.add(T0, "W-001", "walker");
  assert.equal(state(c, "W-001"), "needs_cleaning");
});

test("failed inspection: repair goes on to needs_inspection; damaged return needs cleaning", () => {
  const c = new Closet();
  readyItem(c);
  c.checkout(T0, "W-001", "B-017");
  c.returnItem(T0, "W-001");
  c.clean(T0, "W-001", steps());
  c.inspect(T0, "W-001", false, "cracked");
  assert.equal(state(c, "W-001"), "needs_repair");
  assert.equal(c.repair(T0, "W-001"), "needs_inspection");

  readyItem(c, "W-002");
  c.checkout(T0, "W-002", "B-018");
  assert.equal(c.returnItem(T0, "W-002", "damaged"), "needs_repair");
  assert.equal(c.repair(T0, "W-002"), "needs_cleaning");
});

test("the only way to ready is a passing inspection", () => {
  const into = (target) => STATES.filter((s) => ALLOWED[s].includes(target));
  assert.deepEqual(into("ready"), ["needs_inspection"]);
  assert.deepEqual(ALLOWED.retired, []);
  const c = new Closet();
  c.add(T0, "W-001", "walker");
  assert.equal(codeOf(() => c.move(T0, c.getItem("W-001"), "ready", "skip")), "CLO008");
});

test("a failed inspection needs a reason", () => {
  const c = new Closet();
  c.add(T0, "W-001", "walker");
  c.clean(T0, "W-001", steps());
  assert.throws(() => c.inspect(T0, "W-001", false, "  "), UsageError);
  assert.throws(() => c.retire(T0, "W-001", ""), UsageError);
});

test("checkout rejects days below 1; return rejects an unknown condition", () => {
  const c = new Closet();
  readyItem(c);
  assert.throws(() => c.checkout(T0, "W-001", "B-017", 0), UsageError);
  c.checkout(T0, "W-001", "B-017");
  assert.throws(() => c.returnItem(T0, "W-001", "broken"), UsageError);
});

test("overdue: due today is not overdue; one day later it is; plural words", () => {
  const c = new Closet();
  readyItem(c);
  c.checkout(T0, "W-001", "B-017", 5);
  assert.deepEqual(c.overdueLoans("2026-03-07"), []);
  assert.equal(c.overdueSummary("2026-03-07"), "Overdue: none.");
  assert.equal(c.overdueSummary("2026-03-08"), "Overdue: W-001 with B-017, 1 day.");
  assert.equal(c.overdueSummary("2026-03-09"), "Overdue: W-001 with B-017, 2 days.");
});

test("overdue loans are sorted by due date, oldest first, and filter by category", () => {
  const c = new Closet();
  readyItem(c, "W-001");
  readyItem(c, "C-001", "wheelchair");
  c.checkout(T0, "W-001", "B-001", 30);
  c.checkout(T0, "C-001", "B-002", 10);
  const rows = c.overdueLoans("2026-06-01");
  assert.deepEqual(rows.map((r) => r.item_id), ["C-001", "W-001"]);
  assert.deepEqual(c.overdueLoans("2026-06-01", "walker").map((r) => r.item_id), ["W-001"]);
});

test("status lines: counts follow the checklist order and show the waiting items", () => {
  const c = new Closet();
  returned(c, "W-001");
  c.add(T0, "C-001", "wheelchair");
  assert.deepEqual(c.statusLines(T0), [
    "Loan closet, today Mar 02, 2026",
    "walker: 1 waiting for cleaning",
    "wheelchair: 1 waiting for cleaning",
    "Overdue: none.",
    "Waiting for cleaning: C-001 (0 of 5 steps done), W-001 (0 of 4 steps done).",
  ]);
  assert.deepEqual(c.statusLines(T0, "commode"), [
    "Loan closet, today Mar 02, 2026", "commode: no items", "Overdue: none."]);
});

test("a failure inside an action rolls back every change", () => {
  const c = new Closet();
  readyItem(c);
  const real = c.logEvent;
  c.logEvent = () => { throw new Error("boom"); };
  assert.throws(() => c.checkout(T0, "W-001", "B-017"), /boom/);
  assert.equal(state(c, "W-001"), "ready");
  assert.equal(c.data.loans.length, 0);
  c.logEvent = real;
  c.checkout(T0, "W-001", "B-017");
  c.logEvent = () => { throw new Error("boom"); };
  assert.throws(() => c.returnItem(T0, "W-001"), /boom/);
  assert.equal(state(c, "W-001"), "on_loan");
  assert.equal(c.data.loans[0].back_date, null);
});

test("history keeps both entries of a repeated cycle, in date then event order", () => {
  const c = new Closet();
  returned(c);
  const lines = c.historyLines("W-001");
  assert.equal(lines[0], "Mar 02: added to the closet as walker");
  assert.equal(lines.at(-1), "Mar 02: returned by B-017");
  assert.equal(lines.length, 5);
});

test("export hides borrower codes unless asked", () => {
  const c = new Closet();
  returned(c);
  const plain = c.exportFiles(false);
  assert.ok(!plain["loans.csv"].includes("B-017"));
  assert.ok(!plain["events.csv"].includes("B-017"));
  assert.ok(plain["events.csv"].includes("returned by (borrower)"));
  const full = c.exportFiles(true);
  assert.ok(full["loans.csv"].startsWith("loan_id,item_id,borrower,out_date"));
  assert.ok(full["events.csv"].includes("returned by B-017"));
});

test("csv text with a comma or a quote is quoted", () => {
  const c = new Closet();
  c.add(T0, "W-001", "walker", 'left "wheel", loose');
  assert.ok(c.exportFiles()["items.csv"].includes('"left ""wheel"", loose"'));
});

test("date helpers: leap day, month end, bad dates", () => {
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(daysBetween("2026-02-16", "2026-04-02"), 45);
  assert.ok(isIsoDate("2026-06-01"));
  for (const bad of ["2026-02-30", "2026-6-1", "yesterday", "20260601", ""]) {
    assert.ok(!isIsoDate(bad), bad);
  }
});
