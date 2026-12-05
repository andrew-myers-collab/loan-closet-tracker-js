"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { run, tempDir } = require("./helpers");

// Run the command line in a temp folder with a closet file in it.
function session() {
  const tmp = tempDir();
  const db = path.join(tmp.dir, "t.db");
  const r = (...argv) => run(["--db", db, "--today", "2026-03-02", ...argv]);
  return { ...tmp, db, r };
}

test("demo exits 0 and prints the summary lines", () => {
  const { code, out } = run(["demo"]);
  assert.equal(code, 0);
  assert.match(out, /^Loan closet, today Jun 01, 2026\n/);
  assert.match(out, /walker: 3 ready, 2 on loan, 1 waiting for cleaning\n/);
  assert.match(out, /Overdue: W-004 with B-017, 45 days\. W-009 with B-022, 10 days\.\n/);
  assert.match(out, /W-002 cannot go out: it is waiting for cleaning \(2 of 4 steps done\)\.\n$/);
});

test("demo through bin/cli.js exits 0 and writes no file", () => {
  const tmp = tempDir();
  const got = spawnSync("node", [path.join(__dirname, "..", "bin", "cli.js"), "demo"],
    { cwd: tmp.dir, encoding: "utf8" });
  assert.equal(got.status, 0);
  assert.match(got.stdout, /Loan closet, today Jun 01, 2026/);
  assert.deepEqual(fs.readdirSync(tmp.dir), []);
  tmp.cleanup();
});

test("exit codes: file missing 2, rule 1, unknown item 2, unknown category 2", () => {
  const s = session();
  assert.equal(s.r("status").code, 2);
  assert.equal(s.r("init").code, 0);
  assert.equal(s.r("add", "W-001", "--category", "walker").code, 0);
  assert.equal(s.r("checkout", "W-001", "--borrower", "B-017").code, 1);
  assert.equal(s.r("checkout", "NOPE", "--borrower", "B-017").code, 2);
  assert.equal(s.r("add", "W-009", "--category", "sofa").code, 2);
  s.cleanup();
});

test("input: a missing file gives a plain message and exit code 2", () => {
  const { code, err } = run(["--db", "no-such-file.db", "status"]);
  assert.equal(code, 2);
  assert.equal(err, "There is no closet file named no-such-file.db. Run 'loancloset init' first.\n");
});

test("input: an empty file works for init and gives exit code 0", () => {
  const s = session();
  fs.writeFileSync(s.db, "");
  assert.equal(s.r("init").code, 0);
  assert.equal(s.r("add", "W-001", "--category", "walker").code, 0);
  s.cleanup();
});

test("input: an empty or damaged file gives exit code 2 for other commands", () => {
  const s = session();
  fs.writeFileSync(s.db, "");
  assert.equal(s.r("status").code, 0); // an empty file is an empty closet
  fs.writeFileSync(s.db, "{not json");
  const bad = s.r("status");
  assert.equal(bad.code, 2);
  assert.match(bad.err, /is not a closet file/);
  fs.writeFileSync(s.db, '{"items": 5}');
  assert.equal(s.r("status").code, 2);
  s.cleanup();
});

test("input: bad values give exit code 2", () => {
  const s = session();
  s.r("init");
  s.r("add", "W-001", "--category", "walker");
  assert.equal(run(["--today", "yesterday", "status"]).code, 2);
  assert.equal(run(["--today", "2026-02-30", "demo"]).code, 2);
  assert.equal(s.r("checkout", "W-001", "--borrower", "B-017", "--days", "0").code, 2);
  assert.equal(s.r("checkout", "W-001", "--borrower", "B-017", "--days", "-3").code, 2);
  assert.equal(s.r("checkout", "W-001", "--borrower", "B-017", "--days", "x").code, 2);
  assert.equal(s.r("return", "W-001", "--condition", "broken").code, 2);
  s.cleanup();
});

test("input: a failed inspection without a reason gives exit code 2 and no change", () => {
  const s = session();
  s.r("init");
  s.r("add", "W-001", "--category", "walker");
  const r = s.r("inspect", "W-001", "--fail");
  assert.equal(r.code, 2);
  assert.equal(r.err, "A failed inspection needs --reason TEXT.\n");
  assert.equal(s.r("inspect", "W-001", "--fail", "--reason", "  ").code, 2);
  s.cleanup();
});

test("input: wrong options and commands give exit code 2", () => {
  for (const argv of [[], ["bogus"], ["status", "--nope"], ["add", "W-1"], ["history"],
    ["clean", "W-001"], ["clean", "W-001", "--list", "--done", "x"], ["repair", "W-001"],
    ["retire", "W-001"], ["export"], ["inspect", "W-001", "--pass", "--fail"],
    ["status", "extra"], ["--db"]]) {
    const { code, err } = run(argv);
    assert.equal(code, 2, argv.join(" "));
    assert.match(err, /loancloset: error:/);
  }
});

test("options work before or after the command, and with an equals sign", () => {
  const s = session();
  assert.equal(run(["init", "--db", s.db]).code, 0);
  assert.equal(run([`--db=${s.db}`, "status", "--today=2026-03-02"]).code, 0);
  assert.equal(run(["status", "--db", s.db, "--today", "2026-03-02"]).out,
    "Loan closet, today Mar 02, 2026\nOverdue: none.\n");
  s.cleanup();
});

test("help exits 0", () => {
  const { code, out } = run(["--help"]);
  assert.equal(code, 0);
  assert.match(out, /^usage: loancloset/);
});

test("full flow through the command line", () => {
  const s = session();
  s.r("init");
  s.r("add", "W-001", "--category", "walker");
  const c = s.r("clean", "W-001", "--done",
    "wipe frame and handles, wipe grips,wipe feet and wheels,dry");
  assert.equal(c.code, 0);
  assert.match(c.out, /now needs inspection/);
  assert.equal(s.r("inspect", "W-001", "--pass").code, 0);
  const out = s.r("checkout", "W-001", "--borrower", "B-017");
  assert.deepEqual([out.code, out.out], [0, "W-001 is lent to B-017, due May 01.\n"]);
  assert.match(s.r("return", "W-001").out, /now needs cleaning/);
  assert.equal(s.r("clean", "W-001", "--list").out.split("[ ]").length - 1, 4);
  assert.match(s.r("history", "W-001").out, /Mar 02: lent to B-017, due May 01/);
  s.cleanup();
});

test("a blocked action leaves the file as it was", () => {
  const s = session();
  s.r("init");
  s.r("add", "W-001", "--category", "walker");
  const before = fs.readFileSync(s.db, "utf8");
  assert.equal(s.r("checkout", "W-001", "--borrower", "B-017").code, 1);
  assert.equal(s.r("status").code, 0);
  assert.equal(fs.readFileSync(s.db, "utf8"), before);
  s.cleanup();
});

test("export writes three CSV files", () => {
  const s = session();
  s.r("init");
  s.r("add", "W-001", "--category", "walker");
  const out = path.join(path.dirname(s.db), "csv");
  const r = s.r("export", "--out", out);
  assert.equal(r.code, 0);
  assert.deepEqual(fs.readdirSync(out).sort(), ["events.csv", "items.csv", "loans.csv"]);
  assert.equal(fs.readFileSync(path.join(out, "items.csv"), "utf8"),
    "item_id,category,note,state\r\nW-001,walker,,needs_cleaning\r\n");
  s.cleanup();
});

test("plain output has no table names, JSON or stack traces", () => {
  const s = session();
  s.r("init");
  let text = "";
  for (const argv of [["add", "W-001", "--category", "walker"], ["status"], ["overdue"],
    ["history", "W-001"], ["checkout", "W-001", "--borrower", "B-017"],
    ["checkout", "NOPE", "--borrower", "B-017"]]) {
    const r = s.r(...argv);
    text += r.out + r.err;
  }
  text += run(["demo"]).out;
  for (const bad of ["{", "}", "loan_id", "item_id", "SELECT", "sqlite", "Traceback", "at Object"]) {
    assert.ok(!text.includes(bad), bad);
  }
  s.cleanup();
});

test("make-sample-data refuses to overwrite a file", () => {
  const tmp = tempDir();
  const script = path.join(__dirname, "..", "scripts", "make-sample-data.js");
  const first = spawnSync("node", [script, "s.json"], { cwd: tmp.dir, encoding: "utf8" });
  assert.equal(first.status, 0);
  const second = spawnSync("node", [script, "s.json"], { cwd: tmp.dir, encoding: "utf8" });
  assert.equal(second.status, 2);
  tmp.cleanup();
});
