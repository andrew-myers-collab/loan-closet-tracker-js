"""Make the golden outputs from the original tool.

Usage: python golden/make_golden.py ORIGINAL_DIR
Needs Python 3.12 or newer. Reads golden/cases/*.json, writes golden/expected/*.json.
"""
import glob
import json
import os
import subprocess
import sys
import tempfile

here = os.path.dirname(os.path.abspath(__file__))
orig = os.path.abspath(sys.argv[1])
env = dict(os.environ, PYTHONPATH=orig, PYTHONIOENCODING="utf-8")


def py(args, cwd):
    p = subprocess.run([sys.executable, *args], cwd=cwd, env=env,
                       capture_output=True, text=True, encoding="utf-8")
    return p.returncode, p.stdout, p.stderr


def read_files(folder):
    out = {}
    for name in sorted(os.listdir(folder)):
        with open(os.path.join(folder, name), newline="", encoding="utf-8") as f:
            out[name] = f.read().replace("\r\n", "\n")
    return out


os.makedirs(os.path.join(here, "expected"), exist_ok=True)
for path in sorted(glob.glob(os.path.join(here, "cases", "*.json"))):
    with open(path, encoding="utf-8") as f:
        case = json.load(f)
    result = []
    with tempfile.TemporaryDirectory() as tmp:
        if case["start"] == "sample":
            py([os.path.join(orig, "scripts", "make_sample_data.py"), "t.db"], tmp)
        for step in case["steps"]:
            day = step.get("today", case["today"])
            pre = ["--db", "t.db"] + (["--today", day] if day else [])
            code, out, err = py(["-m", "loancloset", *pre, *step["argv"]], tmp)
            row = {"argv": step["argv"], "code": code, "stdout": out.replace("\r\n", "\n")}
            if step.get("stderr", True):
                row["stderr"] = err.replace("\r\n", "\n")
            for i, a in enumerate(step["argv"]):
                if a == "--out":
                    row["files"] = read_files(os.path.join(tmp, step["argv"][i + 1]))
            result.append(row)
    name = os.path.splitext(os.path.basename(path))[0]
    with open(os.path.join(here, "expected", name + ".json"), "w", encoding="utf-8",
              newline="\n") as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(name, len(result), "steps")
