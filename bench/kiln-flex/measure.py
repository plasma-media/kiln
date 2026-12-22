#!/usr/bin/env python3
"""KILN-12: FlexBox against KilnFlex on an emulator, variants alternating A B A B.

    python3 bench/kiln-flex/measure.py --serial emulator-5582 --runs 5 --out <dir>

Both builds of each screen have to be installed (applicationId suffix = container) and AOT compiled.
Per run and phase: `gfxinfo` frame percentiles and the time inside Compose layout trace sections.
The home screen also needs `bench/ui-proto/fixture/serve.py`. Emulators only.
"""

import argparse
import collections
import json
import os
import re
import statistics
import subprocess
import sys
import time

SCREENS = {
    "settings": ("app.kiln.bench.flex.{m}", "app.kiln.bench.flex.MainActivity"),
    "home": ("app.plasmatv.proto.kiln.{m}", "app.plasmatv.proto.kiln.MainActivity"),
}
UP, DOWN, LEFT, RIGHT, OK = 19, 20, 21, 22, 23
PHASES = {
    "settings": [
        ("scroll", [(DOWN, 29), (UP, 29)], 0.15),
        ("relayout", [(OK, 20)], 0.5),
    ],
    "home": [("scroll", [(RIGHT, 39), (DOWN, 7), (RIGHT, 20), (LEFT, 20), (UP, 7)], 0.12)],
}
TRACE = re.compile(
    r"-(\d+)\s+(?:\([^)]*\)\s+)?\[\d+\]\s+\S+\s+([\d.]+): tracing_mark_write: ([BE])\|?(\d*)\|?(.*)")
# Layout work of Compose: the pass of the window and the prefetch of lazy lists.
LAYOUT = re.compile(r"measureAndLayout|lazy:prefetch:measure|^Compose:onRemeasure", re.I)


def adb(serial, *args, timeout=240):
    return subprocess.run(["adb", "-s", serial, *args], capture_output=True, text=True,
                          errors="replace", timeout=timeout, check=True).stdout


def shell(serial, command):
    return adb(serial, "shell", command)


def neighbour_builds():
    """Build processes of the neighbouring worktree (KILN-13)."""
    found = []
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            cmd = open(f"/proc/{pid}/cmdline", "rb").read().decode(errors="replace")
            cwd = os.readlink(f"/proc/{pid}/cwd")
        except OSError:
            continue
        if re.search(r"gradle|kotlin.*daemon", cmd, re.I) and ("kiln-13" in cmd or "kiln-13" in cwd):
            found.append(int(pid))
    return found


def wait_quiet(limit, patience=900):
    start = time.time()
    while True:
        load, builds = os.getloadavg()[0], neighbour_builds()
        if not builds and load < limit:
            return load, False
        if time.time() - start > patience:
            return load, True
        time.sleep(10)


def foreground(serial, package):
    out = shell(serial, "dumpsys activity activities")
    m = re.search(r"ResumedActivity[:=] ?ActivityRecord\{\S+ \S+ ([^/\s]+)/", out)
    if not m or m.group(1) != package:
        sys.exit(f"ABORTED: foreground is {m.group(1) if m else '?'}, expected {package}")


def gfxinfo(text):
    def number(pattern):
        m = re.search(pattern, text)
        return float(m.group(1)) if m else None
    return {
        "frames": number(r"Total frames rendered: (\d+)"),
        "p50": number(r"\n50th percentile: (\d+)ms"),
        "p95": number(r"\n95th percentile: (\d+)ms"),
        "janky": number(r"Janky frames: (\d+)"),
    }


def sections(text):
    """Durations (ms) of the trace sections by name; nested layout sections are counted once."""
    stack = collections.defaultdict(list)
    out = collections.defaultdict(list)
    for line in text.splitlines():
        m = TRACE.search(line)
        if not m:
            continue
        tid, stamp, kind, _, name = m.groups()
        if kind == "B":
            stack[tid].append((name, float(stamp)))
        elif stack[tid]:
            name, start = stack[tid].pop()
            took = (float(stamp) - start) * 1000
            out[name].append(took)
            if LAYOUT.search(name) and not any(LAYOUT.search(n) for n, _ in stack[tid]):
                out["*layout"].append(took)
    return out


def percentile(values, q):
    if not values:
        return None
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(round(q * (len(ordered) - 1))))]


def run_once(serial, screen, mode, base_url, out, label):
    package, activity = SCREENS[screen]
    package = package.format(m=mode)
    for other, (pattern, _) in SCREENS.items():
        for m in ("flexbox", "kiln"):
            shell(serial, f"am force-stop {pattern.format(m=m)}")
    shell(serial, "logcat -c")
    extra = f" --es baseUrl {base_url}" if screen == "home" else ""
    started = shell(serial, f"am start -W -n {package}/{activity}{extra}")
    total = re.search(r"TotalTime: (\d+)", started)
    time.sleep(10 if screen == "home" else 4)
    foreground(serial, package)
    result = {"startMs": int(total.group(1)) if total else None, "phases": {}}
    for phase, keys, pause in PHASES[screen]:
        script = "; ".join(
            f"for i in $(seq {n}); do input keyevent {code}; sleep {pause}; done" for code, n in keys)
        foreground(serial, package)
        shell(serial, f"dumpsys gfxinfo {package} reset >/dev/null")
        trace = shell(serial, f"atrace --async_start -b 65536 -a {package} view >/dev/null; "
                              f"{script}; sleep 1; atrace --async_stop")
        frames = gfxinfo(shell(serial, f"dumpsys gfxinfo {package}"))
        foreground(serial, package)
        open(os.path.join(out, f"{label}-{phase}.trace"), "w").write(trace)
        found = sections(trace)
        layout = found.get("*layout", [])
        result["phases"][phase] = {
            **frames,
            "layoutTotalMs": round(sum(layout), 2),
            "layoutCount": len(layout),
            "layoutP50Ms": percentile(layout, 0.5),
            "layoutP95Ms": percentile(layout, 0.95),
        }
    return result


def summary(runs):
    lines = ["| screen | phase | metric | flexbox: median (min–max) | kiln: median (min–max) |",
             "|---|---|---|---|---|"]
    for screen, phases in PHASES.items():
        metrics = [("start", "startMs")]
        for phase, _, _ in phases:
            metrics += [(phase, m) for m in ("frames", "p50", "p95", "janky", "layoutCount",
                                             "layoutTotalMs", "layoutP50Ms", "layoutP95Ms")]
        for phase, metric in metrics:
            cells = []
            for mode in ("flexbox", "kiln"):
                values = [r["startMs"] if phase == "start" else r["phases"][phase][metric]
                          for r in runs if r["screen"] == screen and r["mode"] == mode]
                values = [v for v in values if v is not None]
                cells.append(f"{statistics.median(values):.4g} ({min(values):.4g}–{max(values):.4g})"
                             if values else "—")
            lines.append(f"| {screen} | {phase} | {metric} | {cells[0]} | {cells[1]} |")
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", required=True)
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument("--screens", default="settings,home")
    parser.add_argument("--base-url", default="http://10.0.2.2:8765/")
    parser.add_argument("--max-load", type=float, default=6.0)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    if not args.serial.startswith("emulator-"):
        sys.exit("Emulators only.")
    os.makedirs(args.out, exist_ok=True)
    runs = []
    for screen in args.screens.split(","):
        for index in range(args.runs):
            for mode in ("flexbox", "kiln"):
                load, forced = wait_quiet(args.max_load)
                label = f"{screen}-{mode}-{index + 1}"
                result = run_once(args.serial, screen, mode, args.base_url, args.out, label)
                result.update(screen=screen, mode=mode, run=index + 1, loadBefore=round(load, 2),
                              loadAfter=round(os.getloadavg()[0], 2), notQuiet=forced)
                runs.append(result)
                json.dump(runs, open(os.path.join(args.out, "runs.json"), "w"), indent=1)
                print(label, f"load {result['loadBefore']}->{result['loadAfter']}",
                      {p: (v["p50"], v["p95"], v["layoutTotalMs"]) for p, v in result["phases"].items()},
                      flush=True)
    text = summary(runs)
    open(os.path.join(args.out, "summary.md"), "w").write(text)
    print(text)


if __name__ == "__main__":
    main()
