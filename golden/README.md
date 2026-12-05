# Golden files

The original tool (`loan-closet-tracker`, Python) ran on its synthetic sample data. These files hold what it did.

- `cases/NAME.json`: the inputs. A start state (`empty` or `sample`), a default date, and a list of command steps.
  A step can set its own `today`, or set `"stderr": false` when the original prints Python `argparse` usage text.
- `expected/NAME.json`: the output of the original for each step: exit code, stdout, stderr, and the CSV files of each `export` step.
- `make_golden.py`: makes `expected/` from `cases/` by running the original. Run it with Python 3.12 or newer:
  `python golden/make_golden.py PATH_TO_ORIGINAL_FOLDER`.

The cases:

| Case | Content |
|---|---|
| `clean_flow` | One clean path: add, clean, inspect, lend, return, lend again, overdue, status, history. |
| `planted_defects` | The sample closet with its planted defects: overdue loans, half-cleaned item, failed inspection, retired item. Every rule code is triggered; two CSV exports. |
| `edge_cases` | Case and space rules for step names, repeated steps, a loan due today, damaged return, repair, double retire, CSV export. |
| `usage_errors` | Missing file, bad date, bad options, missing reason: exit codes. |

The tests start the port as a new process in a temp folder, with `--db t.db`, and compare each step. Line ends are normalized to LF.
The original keeps its data in SQLite and the port keeps it in a JSON file, so the sample closet is built by the port with the same
sample builder rules, and the `planted_defects` case proves that the data is equal (status, history, and CSV export match).
