# Speed

The goal is a screen that reacts like hand-written Compose on a cheap TV. What matters:

1. **Lists:** `VirtualList` with a stable key and, for equal cards, `itemSize`.
2. **Components:** split big screens. A change recomposes the component that reads it, and one component larger than about 500 nodes may not compile.
3. **Signals:** read them where they are shown, not in the body.
4. **Images:** give a CSS size; use the right resolution.
5. **Effects:** `filter`, `clip-path`, `mask-image` cost GPU time; test on the TV.
6. **Focus:** delay heavy work until focus rests.

## Measure

Measure a release build, AOT-compiled (see below), on the real device. An emulator or a test does not show TV performance. `logFrame(tag, message)` writes timing marks. Benchmark screens live in `bench/ui-proto`.

## Compilation profile (baseline profile)

Right after installation Android runs an app without compiled code. A baseline profile tells ART which classes and methods to compile ahead of time.

**Automatic.** A minified release APK carries `assets/dexopt/baseline.prof` with:

- the Kiln runtime, from rules inside its AAR;
- your generated screens and logic: the Gradle plugin writes one rule per generated package on every build, so a new screen needs nothing;
- the rules of Compose and other libraries, which bring their own.

R8 renames the classes, and the Android Gradle plugin renames the rules with them. `androidx.profileinstaller` comes with the runtime's dependencies.

**When Android uses it** depends on how the app is installed. Checked with `dumpsys package dexopt` on an API 34 emulator:

| Installation | State right after installation |
| --- | --- |
| `adb install app.apk` | `verify`: nothing is compiled, and the first launch does not change that |
| the same, later | `speed-profile` after background dexopt |
| `adb install-multiple app.apk app.dm` | `speed-profile` (`install-dm`) |

Background dexopt runs when the system decides to, normally while the device is idle and charging. Until then `profileinstaller` has only put the profile where ART will find it.

On a real TV (Google TV, 4K HDR, API 34) both `adb` rows gave the same states. Two fresh installations of each kind, the same scrolling: with the `.dm` about half as many late frames, and p95 of fast scrolling 34–36 ms instead of 46–48.

**What the app has to do.**

- Google Play: nothing. Play applies the profile at installation ([Android documentation](https://developer.android.com/topic/performance/baselineprofiles/overview); not checked here).
- Installation from a computer: the build writes `.dm` files to `build/outputs/apk/release/baselineProfiles/`. `output-metadata.json` next to the APK says which one is for which API level. Give the `.dm` the APK's name and install both with `adb install-multiple`.
- Your own updater or a file manager: a single APK gets no profile at installation. An updater that uses `PackageInstaller` can try to add the `.dm` to the same session; this was not checked here.
- After a manual installation on a test device, compile before judging speed: `adb shell cmd package compile -f -m speed-profile <applicationId>`.

The rules cover all of the generated code and the runtime, not the paths your users take, and not your own Kotlin. An app that wants that can record a profile on a device with [Macrobenchmark](https://developer.android.com/topic/performance/baselineprofiles/create-baselineprofile); its rules are merged with Kiln's.
