# svg-cold: cost of the first `<svg>` frame on Android

One screen (rail of 8 labels, logo slot, 6 cards) in three flavors that differ only in the icons:
`none`, `one`, `full` (logo and 8 icons). Release with R8. Findings: [KILN-61](../../docs/reviews/KILN-61.md).

```sh
./gradlew -p bench/svg-cold assembleRelease
```

`raster.patch` is the measured, not adopted, variant of `KilnSvg.kt` (CPU raster cached per icon) with its tests:

```sh
git apply bench/svg-cold/raster.patch
./gradlew -p bench/svg-cold assembleFullRelease -PbenchSuffix=.raster
git apply -R bench/svg-cold/raster.patch
```

Measure with the APKs named `svg-none.apk`, `svg-current.apk`, `svg-raster.apk` in one directory:

```sh
# every start without saved shaders (first launch)
python3 bench/svg-cold/measure.py --serial <serial> --apk-dir <dir> --clear
# later launches: the app lives long enough to save its shader cache
python3 bench/svg-cold/measure.py --serial <serial> --live 8 --frames
```
