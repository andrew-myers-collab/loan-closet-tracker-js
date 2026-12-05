"use strict";
// Write a synthetic closet file. Usage: node scripts/make-sample-data.js [FILE]
const fs = require("node:fs");
const { Closet } = require("../src/core");
const sample = require("../src/sample");

const file = process.argv[2] ?? "sample-closet.json";
if (fs.existsSync(file)) {
  console.error(`${file} already exists. Pick a new name.`);
  process.exit(2);
}
const closet = new Closet();
sample.build(closet);
closet.save(file);
console.log(`Wrote ${file}. Use it with: --db ${file} --today ${sample.DEMO_TODAY}`);
