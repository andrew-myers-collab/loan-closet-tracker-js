"use strict";
// Synthetic sample data and the demo. All names and codes are made up.
const { addDays } = require("./dates");
const { RuleError, checklists, STATE_WORDS } = require("./core");

const DEMO_TODAY = "2026-06-01";

// [item id, category]
const ITEMS = [
  ["W-001", "walker"], ["W-002", "walker"], ["W-003", "walker"],
  ["W-004", "walker"], ["W-005", "walker"], ["W-009", "walker"],
  ["C-001", "wheelchair"], ["C-002", "wheelchair"], ["C-003", "wheelchair"],
  ["S-001", "shower chair"], ["S-002", "shower chair"],
  ["K-001", "crutches"], ["K-002", "crutches"],
  ["M-001", "commode"],
];

// Loans that came back: [item, borrower, out, back, what happens after]
const RETURNED = [
  ["W-001", "B-001", "2025-12-05", "2025-12-30", "ok"],
  ["W-003", "B-002", "2025-12-10", "2026-01-20", "ok"],
  ["W-005", "B-003", "2025-12-12", "2026-02-01", "ok"],
  ["C-001", "B-004", "2025-12-15", "2026-01-25", "ok"],
  ["S-001", "B-005", "2026-01-05", "2026-02-10", "ok"],
  ["K-001", "B-006", "2026-01-08", "2026-03-01", "ok"],
  ["W-001", "B-007", "2026-01-12", "2026-03-05", "ok"],
  ["W-003", "B-008", "2026-02-01", "2026-03-20", "ok"],
  ["C-001", "B-009", "2026-02-10", "2026-04-01", "ok"],
  ["S-001", "B-010", "2026-02-15", "2026-04-10", "ok"],
  ["K-001", "B-011", "2026-03-05", "2026-04-20", "ok"],
  ["W-005", "B-012", "2026-03-01", "2026-04-25", "ok"],
  ["M-001", "B-013", "2026-03-10", "2026-04-05", "damaged"],
  ["K-002", "B-014", "2026-03-12", "2026-04-15", "retire"],
  ["S-002", "B-015", "2026-04-02", "2026-05-10", "fail"],
  ["C-003", "B-016", "2026-04-15", "2026-05-25", "dirty"],
  ["W-002", "B-018", "2026-04-20", "2026-05-30", "half"],
];
// Loans still open (due dates come from the 60 day default).
const OPEN = [
  ["W-004", "B-017", "2026-02-16"], // 45 days overdue on Jun 01
  ["W-009", "B-022", "2026-03-23"], // 10 days overdue on Jun 01
  ["C-002", "B-019", "2026-05-20"], // not overdue
];

// Fill an empty closet with 14 items and 20 loans, using the real rules.
function build(closet) {
  const acts = []; // { day, run }
  const at = (day, run) => acts.push({ day, run });
  const category = new Map(ITEMS);
  const allSteps = (id) => checklists[category.get(id)].clean;

  for (const [id, cat] of ITEMS) {
    at("2025-12-01", (t) => closet.add(t, id, cat));
    at("2025-12-02", (t) => closet.clean(t, id, allSteps(id)));
    at("2025-12-03", (t) => closet.inspect(t, id, true));
  }
  for (const [id, who, out, back, end] of RETURNED) {
    at(out, (t) => closet.checkout(t, id, who));
    at(back, (t) => closet.returnItem(t, id, end === "damaged" ? "damaged" : "ok"));
    if (end === "damaged") at(addDays(back, 3), (t) => closet.repair(t, id));
    if (end === "half") {
      at(addDays(back, 1), (t) => closet.clean(t, id, allSteps(id).slice(0, 2)));
      continue;
    }
    at(addDays(back, end === "damaged" ? 4 : 1), (t) => closet.clean(t, id, allSteps(id)));
    if (end === "dirty") continue;
    if (end === "fail") {
      at(addDays(back, 2), (t) => closet.inspect(t, id, false, "left rear leg does not lock"));
      continue;
    }
    at(addDays(back, end === "damaged" ? 5 : 2), (t) => closet.inspect(t, id, true));
    if (end === "retire") {
      at("2026-05-10", (t) => closet.retire(t, id, "frame bent at the hinge"));
    }
  }
  for (const [id, who, out] of OPEN) at(out, (t) => closet.checkout(t, id, who));
  // Array.sort is stable, so acts on the same day keep their order.
  acts.sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0));
  for (const act of acts) act.run(act.day);
}

// Return the demo text for a closet built by build().
function demoLines(closet, today = DEMO_TODAY) {
  const lines = closet.statusLines(today);
  try {
    closet.checkout(today, "W-002", "B-030");
  } catch (e) {
    if (!(e instanceof RuleError) || e.code !== "CLO001") throw e;
    const { state } = closet.getItem("W-002");
    const extra = state === "needs_cleaning" ? ` (${closet.progress("W-002")})` : "";
    lines.push(`W-002 cannot go out: it is ${STATE_WORDS[state]}${extra}.`);
  }
  return lines;
}

module.exports = { build, demoLines, DEMO_TODAY, ITEMS };
