# loan-closet-tracker-js

[![ci](https://github.com/andrew-myers-collab/loan-closet-tracker-js/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/loan-closet-tracker-js/actions/workflows/ci.yml)

A volunteer loan closet lends walkers, wheelchairs, and shower chairs. When a paper log is the only control, an item can go to the next person without cleaning or a check. This tool records each loan and return. It does not let an item go out again until the cleaning and inspection steps for that return are recorded. This is the JavaScript port of `loan-closet-tracker` (Python). It uses Node 22 and no npm packages, and keeps everything in one local JSON file. It gives the same rules, messages, rule IDs, and exit codes as the original.

## Quick start

```
node bin/cli.js demo                            # runs on synthetic data, writes no file

node bin/cli.js init                            # creates loancloset.json
node bin/cli.js add W-001 --category walker
node bin/cli.js clean W-001 --done "wipe frame and handles,wipe grips,wipe feet and wheels,dry"
node bin/cli.js inspect W-001 --pass
node bin/cli.js checkout W-001 --borrower B-017
node bin/cli.js return W-001
node bin/cli.js status
```

Run the tests: `node --test` (or `npm test`). Run the demo: `npm run demo`.

Global options: `--db FILE` (default `loancloset.json`) and `--today YYYY-MM-DD`. They work before or after the command. Exit codes: 0 ok, 1 a rule blocked the action, 2 usage error or unknown item.

All commands: `init`, `add ITEM --category CAT [--note TEXT]`, `checkout ITEM --borrower CODE [--days N]`, `return ITEM [--condition ok|damaged]`, `clean ITEM --done STEP[,STEP...]` or `--list`, `inspect ITEM --pass` or `--fail --reason TEXT`, `repair ITEM --done`, `retire ITEM --reason TEXT`, `status [--category CAT]`, `overdue`, `history ITEM`, `export --out DIR [--with-borrowers]`, `demo`.

## Sample output

Real output of `node bin/cli.js demo`:

```
Loan closet, today Jun 01, 2026
walker: 3 ready, 2 on loan, 1 waiting for cleaning
wheelchair: 1 ready, 1 on loan, 1 waiting for inspection
shower chair: 1 ready, 1 waiting for repair
crutches: 1 ready, 1 retired
commode: 1 ready
Overdue: W-004 with B-017, 45 days. W-009 with B-022, 10 days.
Waiting for cleaning: W-002 (2 of 4 steps done).
Waiting for inspection: C-003.
Waiting for repair: S-002.
W-002 cannot go out: it is waiting for cleaning (2 of 4 steps done).
```

A blocked checkout on the command line:

```
$ node bin/cli.js checkout W-002 --borrower B-030
W-002 is waiting for cleaning. (CLO001)
```

## The item life cycle

```
add -> needs_cleaning
ready -> (checkout) -> on_loan -> (return) -> needs_cleaning
                                  (return --condition damaged) -> needs_repair
needs_cleaning -> (all cleaning steps done) -> needs_inspection
needs_inspection -> (inspect --pass) -> ready
needs_inspection -> (inspect --fail) -> needs_repair
needs_repair -> (repair --done) -> needs_cleaning
retire: any state except on_loan -> retired
```

Rules the code enforces:

- The only way to `ready` is a passing inspection. There is no skip or override flag.
- Cleaning steps belong to one return. Steps from an earlier return do not count.
- A new item starts as `needs_cleaning`. It must be cleaned and inspected like a returned item.
- After a failed inspection the cleaning is already done. `repair --done` moves the item to `needs_cleaning` and, in the same transaction, on to `needs_inspection`. After a damaged return the item still needs its cleaning.
- Error codes: `CLO001` item not ready; `CLO002` cleaning not complete; `CLO003` item not on loan; `CLO004` unknown item or category; `CLO005` retire while on loan; `CLO006` unknown step (the message lists the valid ones); `CLO007` bad borrower code. `CLO008`: the action does not fit the item's state (for example, cleaning an item that is ready, or adding an item twice).

## Checklists and how to edit them

The steps live in `src/checklists.json`, one `clean` list and one `inspect` list for each category. The text is generic. The closet must write its own cleaning and inspection steps with a qualified person, and edit the file to match. Keep commas out of step names, because `clean --done` splits on commas. To add a category, add a block to the file. If you change a list while an item is mid-cleaning, the new list applies at once.

## Privacy

Stored: item id, category, a short note, state, a borrower code (such as `B-017`), dates, and the history of state changes. Not stored: name, phone, address, or health data. There is no field for them. The code must match `^[A-Z]-?\d{3,6}$`. The volunteer looks up the contact in the closet's own system. `export` leaves out the borrower column, and hides borrower codes in the event text, unless you pass `--with-borrowers`. Do not put personal details in `--note`, `--reason`, or inspection reasons. The tool cannot check free text.

## Design notes

- `src/core.js` holds one state table (`ALLOWED`) as the only source of legal moves. Every change goes through one method (`move`) that checks it and writes the event row. A test checks that no path leads to `ready` without a passing inspection.
- Each action runs inside `Closet.tx()`. It copies the data first and restores the copy if the action throws, so a failed action changes nothing. The command line saves the file only after a command succeeds. The file is written to a temp file and renamed.
- The data is four plain lists (`items`, `loans`, `steps`, `events`) with the same field names as the tables of the original. They are saved as one JSON file.
- `src/args.js` is a small argument parser. It gives the options, required options, choices, and exclusive groups of the original, and exit code 2 for each usage error.
- Loan length is `LOAN_DAYS` in `src/config.js` (60). Due date is the out date plus calendar days. An item is overdue only when the due date is before today. Date math runs in UTC on ISO strings.
- Dates in messages use English month names (`Mar 02`). CSV files use ISO dates and CRLF line ends, as in the original.
- Event times are dates, taken from `--today` (default: the real date).
- The demo builds its data in memory through the same rules as real use. `node scripts/make-sample-data.js sample.json` writes the same data to a file. Use `--db sample.json --today 2026-06-01` to explore it. `samples/sample-closet.json` is that file.
- Tests: `tests/golden.test.js` replays four command scripts from `golden/` against the port and compares exit code, stdout, stderr, and CSV files with the output of the original. `tests/rules.test.js` and `tests/cli.test.js` cover each rule ID and the input errors.

## Differences from the original

- Storage: a JSON file instead of SQLite (the original uses only the Python standard library; Node 22 has no stable SQLite and this port uses no packages). Default file: `loancloset.json` instead of `loancloset.db`. The option name `--db` is the same. A closet file of the original cannot be read.
- An empty file counts as a new closet. A file that is not valid JSON, or has no closet lists, gives exit code 2 with a plain message. The original shows a Python error for such a file.
- Usage text and the wording of usage errors come from a small hand-written parser, not from `argparse`. The exit code (2) is the same. The `--help` text is shorter. Shortened option names (`--cat`) are not accepted.
- `--today` accepts only `YYYY-MM-DD`. Python 3.12 also accepts some other ISO forms.
- Borrower codes: digits are `0-9` only.
- `scripts/make_sample_data.py` became `scripts/make-sample-data.js` and writes JSON.
- Left out: nothing of the commands, rules, or messages. The original has no HTML, SVG, or web page.

## Limits

- No fees, reservations, photos, web page, network, or accounts.
- No undo. A wrong entry is fixed by a new entry; the history keeps both.
- One writer at a time. The file has no lock. Two commands at the same time can lose a change.
- The checklist is read from the source folder, not from the closet file.
- The tool gives no medical or cleaning-chemical advice.

## Data and scope

All data is synthetic. Item ids, borrower codes, and dates are made up.

This tool records steps. It does not say that an item is clean or safe.

## License

MIT. See [LICENSE](LICENSE).
