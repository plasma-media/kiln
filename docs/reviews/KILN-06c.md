# Отчёт по задаче KILN-06c — `DoubleFormatter` и `@jridgewell/gen-mapping`

> **Ветка:** `kiln-06c` · **Дата:** 2026-12-22 · **Решение:** [`docs/decisions.md`](../decisions.md) (2026-12-22 «Готовые реализации вместо своих», п. 3)

## 1. Что сделано (по пунктам приёмки)

| # | Пункт приёмки | Статус | Файлы и строки | Свидетельство |
| --- | --- | --- | --- | --- |
| 1 | Заменить `kilnFormatPositive`/`kilnFormatNumber` (`BigDecimal`-путь) в `packages/runtime-logic` на порт `DoubleFormatter` (MIT, Raffaello Giulietti, Schubfach) из Rhino; сохранить копирайт и MIT, ничего из MPL-2.0 не брать; обновить `THIRD_PARTY_NOTICES.md` | Выполнено | `packages/runtime-logic/src/main/java/app/kiln/logic/DoubleFormatter.java:1-284`, `packages/runtime-logic/src/main/java/app/kiln/logic/MathUtils.java:1-791`, `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt:125`, `THIRD_PARTY_NOTICES.md:1-66` | Портированы только два MIT-файла из `mozilla/rhino` (`24ff6229c145e61dba66c9d4743b1dca17c75158`); `Decimal.java` (без MIT-шапки, под MPL-2.0) не заимствован — написан собственный форматер `formatEcmaScript` на `char[32]` без `BigDecimal`. `Math.multiplyHigh` (API 31+) заменён на чистую Java-реализацию `multiplyHigh` (совместима с Android `minSdk = 28`, сверена с `java.lang.Math.multiplyHigh` на граничных и 10 000 случайных парах). `BigDecimal` удалён из `KilnLogicRuntime.kt`. |
| 2 | Заменить ручной VLQ-кодер `packages/logic/src/source-map.ts` на `@jridgewell/gen-mapping` (MIT, проверить LICENSE версии); поведение карт (включая `throwIfAborted` и `findEntry`) не изменилось | Выполнено | `packages/logic/package.json:10-13`, `packages/logic/src/source-map.ts:1-129`, `pnpm-lock.yaml`, `THIRD_PARTY_NOTICES.md:40-66` | Проверен `LICENSE` в установленном `@jridgewell/gen-mapping@0.3.13` (MIT, Copyright 2024 Justin Ridgewell). `encodeVlq` и ручной цикл VLQ удалены; `buildSourceMapV3` переведён на `GenMapping`/`addSegment`/`setSourceContent`/`toEncodedMap`. Все тесты карт (включая F6 `findEntry` для вставленных `kilnThrowIfAborted`) зелёные. |
| 3 | Все 149/65 дифференциальных фикстур проходят; сверка записи чисел с Node на ≥200 000 значений (разовый прогон + быстрый unit-тест); ≥3 мутации | Выполнено | `packages/runtime-logic/src/test/kotlin/app/kiln/logic/KilnLogicRuntimeTest.kt:15-200`, `packages/runtime-logic/build.gradle.kts:47-55` | 149/65 фикстур прошли в Node и pure-JVM (`test:diff`). Разовый прогон `numberFormattingParityWithNode` на `250 000` значениях (`-Dkiln.number.parity.count=250000`, субнормальные, границы степеней 10 и 2, псевдослучайные биты SplitMix64 с фиксированным seed `0x5EED_06C_2026L`): `checked=250000 mismatches=0`. В штатном unit-тесте прогоняется выборка `2 000` значений за < 1 с. Все 3 мутации убиты (`exit=1`). |
| 4 | Обновить `docs/dev/logic.md` и подготовить отчёт `docs/reviews/KILN-06c.md` | Выполнено | `docs/dev/logic.md:25,134`, `docs/reviews/KILN-06c.md` | Точечные правки в `docs/dev/logic.md` (указаны `DoubleFormatter` без `BigDecimal` и `@jridgewell/gen-mapping`). |

## 2. Объём изменений (LOC до / после)

| Файл | До (LOC) | После (LOC) | Изменение |
| --- | ---: | ---: | --- |
| `packages/logic/src/source-map.ts` | 153 | 129 | −24 (удалён ручной VLQ-кодер `encodeVlq` и ручная сборка сегментов) |
| `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt` | 1 238 | 1 204 | −34 (удалены `kilnFormatPositive`, ветки `kilnFormatNumber` и `BigDecimal`) |
| `packages/runtime-logic/src/main/java/app/kiln/logic/DoubleFormatter.java` | — | 284 | +284 (порт MIT `DoubleFormatter` из Rhino + API-28 `multiplyHigh` + `formatEcmaScript`) |
| `packages/runtime-logic/src/main/java/app/kiln/logic/MathUtils.java` | — | 791 | +791 (порт MIT `MathUtils` с таблицами Schubfach из Rhino) |

## 3. Прогоны проверок

| Команда | Exit | Время | Ключевые строки вывода |
| --- | ---: | ---: | --- |
| `./gradlew -p packages/runtime-logic test --no-daemon --rerun-tasks --tests 'app.kiln.logic.KilnLogicRuntimeTest' -Dkiln.number.parity.count=250000` | 0 | 26 s | `DoubleFormatter Node parity: checked=250000 mismatches=0`, `BUILD SUCCESSFUL in 26s` |
| `pnpm install --frozen-lockfile` | 0 | 95 ms | `Lockfile passes supply-chain policies`, `Lockfile is up to date` |
| `pnpm typecheck` | 0 | 126 ms | `tsrs -p tsconfig.json` (0 ошибок) |
| `pnpm test` | 0 | 3 370 ms | `tests 65`, `pass 65`, `fail 0` |
| `pnpm --dir packages/logic run test:diff` | 0 | 17 837 ms | `tests 6`, `pass 6`, `fail 0` (149 позитивных Node+JVM, 65 негативных, golden, F1/F6/F10) |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 5 224 ms | `DoubleFormatter Node parity: checked=2000 mismatches=0`, `BUILD SUCCESSFUL in 4s` |
| `pnpm -r why typescript` | 0 | 31 ms | (пустой вывод) |
| `python3 tools/check-spec.py` | 0 | 55 ms | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 53 диагностик, 18 сценариев фокуса)` |
| `python3 tools/check-privacy.py` | 0 | см. финал | Проверено последним шагом после финализации отчёта (`privacy: 0 hits`) |

## 4. Мутации

Каждая мутация вносилась по одной, прогонялся целевой тест, затем файл откатывался через `git checkout -- <файл>`:

| # | Область и мутация | Команда | Exit | Упавшие тесты |
| --- | --- | --- | ---: | --- |
| 1 | Формат экспоненты (`DoubleFormatter.java`: `e <= 20` → `e <= 19`) | `./gradlew -p packages/runtime-logic test --no-daemon --tests 'app.kiln.logic.KilnLogicRuntimeTest'` | 1 | `numberFormattingMatchesEcmaScript` (строка 27, `1e20`), `numberFormattingParityWithNode` (`checked=2000 mismatches=9`) |
| 2 | Знак нуля (`DoubleFormatter.java`: `return "0"` → `return bits < 0 ? "-0" : "0"`) | `./gradlew -p packages/runtime-logic test --no-daemon --tests 'app.kiln.logic.KilnLogicRuntimeTest'` | 1 | `numberFormattingMatchesEcmaScript` (строка 20, `-0.0`), `numberFormattingParityWithNode` (`checked=2000 mismatches=1`) |
| 3 | Карта исходников JS (`packages/logic/src/source-map.ts`: `m.srcLine` → `m.srcLine + 1`) | `node --test packages/logic/test/differential.test.ts` | 1 | `F6: JS source map maps every inserted kilnThrowIfAborted to its own await, including multiline callbacks` (сдвиг `line: 4, 6, 5` вместо `3, 5, 4`) |

## 5. Что НЕ проверено

- Физические ТВ, эмулятор Android и проект Plasma не затрагивались (ограничение задачи). Совместимость `DoubleFormatter` с Android `minSdk = 28` обеспечена заменой `Math.multiplyHigh` (API 31+) на чистый 32-битный `multiplyHigh`, но на устройстве API 28 прогон не выполнялся.

## 6. Риски и вопросы

- Рисков регрессии не выявлено: 250 000 значений IEEE-754 совпали с Node побайтно (0 расхождений), все 149/65 дифференциальных фикстур и тесты карт исходников зелёные.
- Лицензионная чистота: из Rhino взяты исключительно два файла с явной MIT-шапкой Raffaello Giulietti (`DoubleFormatter.java`, `MathUtils.java`); файл `Decimal.java` (без MIT-шапки в Rhino, т. е. MPL-2.0) не использовался.

## 7. Версии инструментов и изменённые файлы

- **Инструменты:** Node `v24.15.0`, pnpm `12.5.1`, OpenJDK `21.0.13.1`, Gradle `9.9.1`, Kotlin `2.4.21`, `tsrs 7.1.0`.
- **Изменённые и добавленные файлы:**
  - `THIRD_PARTY_NOTICES.md`
  - `docs/dev/logic.md`
  - `docs/reviews/KILN-06c.md`
  - `packages/logic/package.json`
  - `packages/logic/src/source-map.ts`
  - `pnpm-lock.yaml`
  - `packages/runtime-logic/build.gradle.kts`
  - `packages/runtime-logic/src/main/java/app/kiln/logic/DoubleFormatter.java`
  - `packages/runtime-logic/src/main/java/app/kiln/logic/MathUtils.java`
  - `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt`
  - `packages/runtime-logic/src/test/kotlin/app/kiln/logic/KilnLogicRuntimeTest.kt`
