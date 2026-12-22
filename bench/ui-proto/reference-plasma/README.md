# Эталон «Главная как в Plasma» (`reference-plasma`)

> **Происхождение:** код перенесён из Plasma (GPLv3) по `.orchestration/ref/`; каркас — из `bench/ui-proto/reference-compose`. Лицензия: GPLv3, стенд, не входит в библиотеку Kiln.

Одна Главная: герой с запечёнными скримами, ряды постеров с раскрытием на фокусе, свёрнутое меню слева. Данные — фикстура по HTTP из `baseUrl` (сервер: `bench/ui-proto/fixture/`).

Сборка (из корня репозитория):
```sh
./gradlew -p bench/ui-proto/reference-plasma assembleRelease --no-daemon
```

Запуск (эмулятор, фикстура на `10.0.2.2:8765`):
```sh
adb shell am start -n app.plasmatv.proto.plasma/.MainActivity --es baseUrl http://10.0.2.2:8765/
```

| Файл | Откуда в Plasma | Что убрано |
| --- | --- | --- |
| `Tokens.kt` | `ui/design/Tokens.kt` | неиспользуемые токены (остальные экраны) |
| `PlasmaTheme.kt` | `ui/design/PlasmaTheme.kt` | ничего |
| `PlasmaFocusModifier.kt` | `ui/design/PlasmaFocusModifier.kt` | ничего (карточка вызывает с `scale=1f`) |
| `MediaRow.kt` | `ui/design/MediaRow.kt` | `focusRow(fallback)` определён здесь, а не в отдельном файле |
| `MediaArtworkCard.kt` | `ui/design/MediaArtworkCard.kt` | progress/wide/caption/badge/pill/watch/grid-режим/язык; `RatingBadges(tmdb)` вместо `ratings` |
| `Backdrop.kt` | `ui/components/Backdrop.kt` | `Backdrop`/`BackdropFrame` (скримы запечены в картинку) |
| `HomeScreen.kt` | `ui/home/HomeScreen.kt` | ViewModel/LoadState/скелетоны героя/профильный текст/язык |
| `Ratings.kt` | `ui/design/Ratings.kt` | ничего |
| `Skeleton.kt` | `ui/design/Skeleton.kt` | всё, кроме `rememberSkeletonAlpha`/`skeletonShape` |
| `RailStatic.kt` | `ui/design/NavRail.kt` | фокус/нажатия/раскрытие/аватар/синхронизация |
| `Fixture.kt`, `ProtoLog.kt`, `MainActivity.kt` | каркас `reference-compose` | — |