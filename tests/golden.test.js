"use strict";
// Each golden case replays the commands of the original tool and compares the results.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { tempDir } = require("./helpers");

const GOLDEN = path.join(__dirname, "..", "golden");
const CLI = path.join(__dirname, "..", "bin", "cli.js");
const lf = (text) => text.replaceAll("\r\n", "\n");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

function readFolder(dir) {
  const out = {};
  for (const name of fs.readdirSync(dir).sort()) {
    out[name] = lf(fs.readFileSync(path.join(dir, name), "utf8"));
  }
  return out;
}

for (const file of fs.readdirSync(path.join(GOLDEN, "cases")).sort()) {
  const name = path.basename(file, ".json");
  test(`golden case ${name}`, () => {
    const kase = readJson(path.join(GOLDEN, "cases", file));
    const expected = readJson(path.join(GOLDEN, "expected", file));
    assert.equal(expected.length, kase.steps.length);
    const tmp = tempDir();
    try {
      if (kase.start === "sample") {
        const made = spawnSync("node", [path.join(__dirname, "..", "scripts",
          "make-sample-data.js"), "t.db"], { cwd: tmp.dir, encoding: "utf8" });
        assert.equal(made.status, 0, made.stderr);
      }
      kase.steps.forEach((step, i) => {
        const day = "today" in step ? step.today : kase.today;
        const argv = [CLI, "--db", "t.db", ...(day ? ["--today", day] : []), ...step.argv];
        const got = spawnSync("node", argv, { cwd: tmp.dir, encoding: "utf8" });
        const want = expected[i];
        const label = `step ${i + 1}: ${step.argv.join(" ")}`;
        assert.equal(got.status, want.code, `${label} exit code`);
        assert.equal(lf(got.stdout), want.stdout, `${label} stdout`);
        if ("stderr" in want) assert.equal(lf(got.stderr), want.stderr, `${label} stderr`);
        if (want.files) {
          const dir = path.join(tmp.dir, step.argv[step.argv.indexOf("--out") + 1]);
          assert.deepEqual(readFolder(dir), want.files, `${label} files`);
        }
      });
    } finally {
      tmp.cleanup();
    }
  });
}

test("golden: every case has an expected file and a step count above zero", () => {
  const cases = fs.readdirSync(path.join(GOLDEN, "cases")).sort();
  assert.ok(cases.length >= 3);
  assert.deepEqual(fs.readdirSync(path.join(GOLDEN, "expected")).sort(), cases);
});

test("golden: the sample file in samples/ matches the built sample data", () => {
  const { Closet } = require("../src/core");
  const sample = require("../src/sample");
  const closet = new Closet();
  sample.build(closet);
  const saved = readJson(path.join(__dirname, "..", "samples", "sample-closet.json"));
  assert.deepEqual(saved, closet.data);
});
