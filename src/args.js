"use strict";
// A small argument parser for the closet commands. Output goes to the caller.
const { isIsoDate } = require("./dates");

const ISO_ERROR = "use the form YYYY-MM-DD";

const toDate = (text) => {
  if (!isIsoDate(text)) throw new Error(ISO_ERROR);
  return text;
};
const toDays = (text) => {
  const n = /^\s*[+-]?\d+\s*$/.test(text) ? Number(text) : 0;
  if (n < 1) throw new Error("use a whole number of 1 or more");
  return n;
};
const oneOf = (choices) => (text) => {
  if (!choices.includes(text)) {
    throw new Error(`invalid choice: '${text}' (choose from ${choices.join(", ")})`);
  }
  return text;
};

// Each option: key (name in the result), arg (takes a value), parse, required.
const SHARED = {
  "--db": { key: "db", arg: true },
  "--today": { key: "today", arg: true, parse: toDate },
};

const item = ["itemId"];
const COMMANDS = {
  init: { pos: [], opts: {} },
  add: { pos: item, opts: {
    "--category": { key: "category", arg: true, required: true },
    "--note": { key: "note", arg: true } } },
  checkout: { pos: item, opts: {
    "--borrower": { key: "borrower", arg: true, required: true },
    "--days": { key: "days", arg: true, parse: toDays } } },
  return: { pos: item, opts: {
    "--condition": { key: "condition", arg: true, parse: oneOf(["ok", "damaged"]) } } },
  clean: { pos: item, one: ["--done", "--list"], opts: {
    "--done": { key: "done", arg: true },
    "--list": { key: "list" } } },
  inspect: { pos: item, one: ["--pass", "--fail"], opts: {
    "--pass": { key: "passed" },
    "--fail": { key: "fail" },
    "--reason": { key: "reason", arg: true } } },
  repair: { pos: item, opts: { "--done": { key: "done", required: true } } },
  retire: { pos: item, opts: { "--reason": { key: "reason", arg: true, required: true } } },
  status: { pos: [], opts: { "--category": { key: "category", arg: true } } },
  overdue: { pos: [], opts: {} },
  history: { pos: item, opts: {} },
  export: { pos: [], opts: {
    "--out": { key: "out", arg: true, required: true },
    "--with-borrowers": { key: "withBorrowers" } } },
  demo: { pos: [], opts: {} },
};

const NEGATIVE_NUMBER = /^-\d+$|^-\d*\.\d+$/;
const looksLikeOption = (t) => t.startsWith("-") && t !== "-" && !NEGATIVE_NUMBER.test(t);

class ArgError extends Error {}
class HelpRequest extends Error {}

// Return { command, db, today, ...options } or throw ArgError or HelpRequest.
function parseArgs(argv) {
  const result = {};
  let spec = null;
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    let token = argv[i];
    if (token === "-h" || token === "--help") throw new HelpRequest();
    if (!looksLikeOption(token)) {
      if (!spec) {
        if (!Object.hasOwn(COMMANDS, token)) {
          throw new ArgError(`argument command: invalid choice: '${token}' `
            + `(choose from ${Object.keys(COMMANDS).join(", ")})`);
        }
        result.command = token;
        spec = COMMANDS[token];
      } else {
        positional.push(token);
      }
      continue;
    }
    let inline = null;
    const eq = token.indexOf("=");
    if (token.startsWith("--") && eq > 0) {
      inline = token.slice(eq + 1);
      token = token.slice(0, eq);
    }
    const opt = SHARED[token] ?? (spec && spec.opts[token]);
    if (!opt) throw new ArgError(`unrecognized arguments: ${argv[i]}`);
    let value = true;
    if (opt.arg) {
      if (inline !== null) {
        value = inline;
      } else if (i + 1 < argv.length && !looksLikeOption(argv[i + 1])) {
        i += 1;
        value = argv[i];
      } else {
        throw new ArgError(`argument ${token}: expected one argument`);
      }
      if (opt.parse) {
        try {
          value = opt.parse(value);
        } catch (err) {
          throw new ArgError(`argument ${token}: ${err.message}`);
        }
      }
    }
    result[opt.key] = value;
  }
  if (!spec) throw new ArgError("the following arguments are required: command");
  if (positional.length > spec.pos.length) {
    throw new ArgError(`unrecognized arguments: ${positional.slice(spec.pos.length).join(" ")}`);
  }
  if (positional.length < spec.pos.length) {
    throw new ArgError("the following arguments are required: "
      + spec.pos.slice(positional.length).join(", "));
  }
  spec.pos.forEach((key, i) => { result[key] = positional[i]; });
  const missing = Object.entries(spec.opts)
    .filter(([, o]) => o.required && result[o.key] === undefined).map(([name]) => name);
  if (missing.length) {
    throw new ArgError(`the following arguments are required: ${missing.join(", ")}`);
  }
  if (spec.one) {
    const given = spec.one.filter((name) => result[spec.opts[name].key] !== undefined);
    if (given.length > 1) {
      throw new ArgError(`argument ${given[1]}: not allowed with argument ${given[0]}`);
    }
    if (!given.length) {
      throw new ArgError(`one of the arguments ${spec.one.join(" ")} is required`);
    }
  }
  return result;
}

const USAGE = `usage: loancloset [--db FILE] [--today YYYY-MM-DD] COMMAND [options]

Track loans, cleaning and inspection.

commands: ${Object.keys(COMMANDS).join(", ")}
`;

module.exports = { parseArgs, ArgError, HelpRequest, USAGE };
