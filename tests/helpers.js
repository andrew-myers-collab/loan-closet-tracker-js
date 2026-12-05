"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Closet, checklists } = require("../src/core");
const { run } = require("../src/cli");

const T0 = "2026-03-02";

const steps = (category = "walker", kind = "clean") => checklists[category][kind];

// Add an item and bring it to ready through the real rules.
function readyItem(closet, id = "W-001", category = "walker", today = T0) {
  closet.add(today, id, category);
  closet.clean(today, id, steps(category));
  closet.inspect(today, id, true);
}

const state = (closet, id) => closet.getItem(id).state;

// A new temp folder. The caller removes it with the returned cleanup function.
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "closet-"));
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

module.exports = { Closet, T0, steps, readyItem, state, tempDir, run };
