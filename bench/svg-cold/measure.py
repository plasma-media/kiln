#!/usr/bin/env python3
"""Cold starts and animation frames of the svg-cold builds on one device.

Sends no keys and changes no settings: only install, am start, am force-stop,
dumpsys, and (with --clear) pm clear of the bench's own packages. Stops if
something else is in the foreground after a launch.
"""
import argparse
import re
import statistics
import subprocess
import time

PREFIX = "app.kiln.bench.svg."
VARIANTS = {"none": "none", "current": "full", "raster": "full.raster"}

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--serial", required=True)
parser.add_argument("--apk-dir", help="install svg-<variant>.apk from this directory first")
parser.add_argument("--runs", type=int, default=14)
parser.add_argument("--live", type=float, default=1.5, help="seconds the app stays up (HWUI saves shaders after ~4 s)")
parser.add_argument("--clear", action="store_true", help="pm clear before every start: no saved shader cache")
parser.add_argument("--frames", action="store_true", help="gfxinfo while the colour and the scale animate")
args = parser.parse_args()


def adb(*command):
    return subprocess.run(["adb", "-s", args.serial, *command], capture_output=True, text=True,
                          check=True, timeout=120).stdout


def start(package, *extra):
    adb("shell", "am", "force-stop", package)
    if args.clear:
        adb("shell", "pm", "clear", package)
    time.sleep(2)
    out = adb("shell", "am", "start", "-W", "-n", f"{package}/app.kiln.bench.svg.MainActivity", *extra)
    resumed = [line for line in adb("shell", "dumpsys", "activity", "activities").splitlines() if "ResumedActivity" in line]
    if not resumed or package not in resumed[0]:
        raise SystemExit(f"ABORTED: {package} is not in the foreground")
    if "LaunchState: COLD" not in out:
        raise SystemExit(f"ABORTED: not a cold start:\n{out}")
    return int(re.search(r"TotalTime: (\d+)", out).group(1))


if args.apk_dir:
    for variant in VARIANTS:
        adb("install", "-r", f"{args.apk_dir}/svg-{variant}.apk")
    time.sleep(15)

times = {variant: [] for variant in VARIANTS}
for run in range(args.runs):
    order = list(VARIANTS) if run % 2 == 0 else list(VARIANTS)[::-1]
    for variant in order:
        times[variant].append(start(PREFIX + VARIANTS[variant]))
        time.sleep(args.live)
        adb("shell", "am", "force-stop", PREFIX + VARIANTS[variant])
for variant, values in times.items():
    print(f"{variant:8} n={len(values)} median={statistics.median(values):.0f} min={min(values)} max={max(values)} {values}")

for variant, suffix in VARIANTS.items() if args.frames else []:
    package = PREFIX + suffix
    for animation in ("color", "scale"):
        start(package, "--es", "anim", animation)
        time.sleep(4)
        adb("shell", "dumpsys", "gfxinfo", package, "reset")
        time.sleep(10)
        info = adb("shell", "dumpsys", "gfxinfo", package)
        keep = ("Total frames", "Janky frames:", "50th percentile", "90th percentile", "99th percentile")
        print(variant, animation, "; ".join(line.strip() for line in info.splitlines() if line.strip().startswith(keep)))
    memory = adb("shell", "dumpsys", "meminfo", package)
    print(variant, re.search(r"TOTAL PSS:\s+\d+", memory).group(0))
    adb("shell", "am", "force-stop", package)
