#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
serial=emulator-5580
avd="$(adb -s "$serial" emu avd name | head -n 1 | tr -d '\r')"
if [[ "$avd" != tv36x64 ]]; then
    printf 'Expected tv36x64 on %s\n' "$serial" >&2
    exit 1
fi

server_log="$(mktemp)"
result_log="$(mktemp)"
python3 data-smoke-server.py >"$server_log" 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true; rm -f "$server_log" "$result_log"' EXIT
for attempt in {1..40}; do
    if [[ -s "$server_log" ]]; then break; fi
    sleep 0.1
done
read -r port < "$server_log"
if [[ ! "$port" =~ ^[0-9]+$ ]]; then
    cat "$server_log" >&2
    exit 1
fi

adb -s "$serial" install -r build/outputs/apk/debug/kiln-android-fixture-debug.apk
adb -s "$serial" install -r build/outputs/apk/androidTest/debug/kiln-android-fixture-debug-androidTest.apk
adb -s "$serial" shell am instrument -w -e port "$port" app.kiln.fixture.test/app.kiln.fixture.DataSmokeRunner |
    tee "$result_log"
rg -q KILN_DATA_SMOKE_OK "$result_log"
