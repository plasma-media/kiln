# Ревью KILN-06c-R1 — замена записи чисел и карт исходников

> **Ветка:** `kiln-06c` (без префикса аккаунта) · **Дата:** 2026-12-22 · **Роль:** ревьюер (автор — Gemini)
> **Объект:** `git diff main...HEAD` (11 файлов, +1417/−83) · **Отчёт автора:** [KILN-06c.md](KILN-06c.md) · **Решение:** [decisions.md](../decisions.md) 2026-12-22 «Готовые реализации вместо своих», п. 3

## 1. Вердикт

**merge** — находок P0–P2 нет; все пункты приёмки проверены прогонами, лицензии сверены с оригиналами, отчёт автора честен (все ключевые заявления воспроизведены).

## 2. Критерии приёмки

| # | Пункт (задание + решение п. 3) | Статус | Свидетельство |
| --- | --- | --- | --- |
| 1 | Запись чисел на `DoubleFormatter` (MIT, Schubfach) из Rhino; копирайт и MIT сохранены; ничего из MPL-2.0; `THIRD_PARTY_NOTICES.md` | выполнено | `MathUtils.java` побайтово идентичен оригиналу Rhino (коммит `24ff6229c145e61dba66c9d4743b1dca17c75158`, проверен в `/tmp/kiln-reuse/rhino`) кроме строки `package`; MIT-шапка сохранена в обоих файлах; `DoubleFormatter.java`: алгоритмическое ядро (`toString`/`toDecimalImpl`/`toDecimalFull`/`rop`) идентично оригиналу, заменены только `Math.multiplyHigh` → собственная `multiplyHigh` (строки 135, 174, 176) и `Decimal` (MPL) → собственный `formatEcmaScript` (строки 201–283); ссылок на `Decimal`/`DecimalFormatter` в порте нет, `BigDecimal` в `packages/runtime-logic/src/main` не осталось (grep); `THIRD_PARTY_NOTICES.md` содержит оба компонента, тексты лицензий сверены с `node_modules/.pnpm/@jridgewell+gen-mapping@0.3.13/.../LICENSE` (MIT, Copyright 2024 Justin Ridgewell) и шапками Rhino; оба GitHub-URL проверены `curl -sIL` → 200 |
| 2 | Карты на `@jridgewell/gen-mapping` (MIT); поведение не изменилось | выполнено | См. раздел «Сверка карт main↔ветка» ниже: на 147 фикстурах + 2 доп. исходниках карты старого и нового энкодера идентичны, кроме завершающей `;` (пустая последняя строка без сегментов — нейтрально по Source Map v3); F6 с точными координатами `{3,3},{5,5},{4,3}` зелёный; `cli.test.ts` (проверка `sourcesContent`) зелёный |
| 3 | 149/65 фикстур; сверка с Node ≥200 000 значений; ≥3 мутации | выполнено | `test:diff` 6/6 exit 0; паритет 250 000: `checked=250000 mismatches=0` exit 0 (мой прогон); 5 мутаций (2 своих + 3 автора воспроизведены) — все убиты, см. раздел «Мутации» |
| 4 | `docs/dev/logic.md` обновлён; отчёт готов | выполнено | Точечные правки в `docs/dev/logic.md` (строки 25, 148): `DoubleFormatter` без `BigDecimal`, `@jridgewell/gen-mapping`; отчёт автора на месте |

## 3. Находки

**P0–P2: нет.** P3: нет (см. «Вопросы»).

## 4. Прогоны

| Команда | Exit | Время | Ключевые строки |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0.04 с | `Lockfile is up to date` |
| `pnpm typecheck` | 0 | 1.8 с | без ошибок |
| `pnpm test` | 0 | 6.1 с | `tests 65`, `pass 65`, `fail 0` |
| `pnpm --dir packages/logic run test:diff` | 0 | 22.1 с | `tests 6`, `pass 6`, `fail 0` (включая F6, золотые, 149+65 фикстур) |
| `./gradlew -p packages/runtime-logic test --no-daemon --rerun-tasks` | 0 | 20.4 с | `DoubleFormatter Node parity: checked=2000 mismatches=0`, `BUILD SUCCESSFUL` |
| `./gradlew -p packages/runtime-logic test --no-daemon --rerun-tasks --tests 'app.kiln.logic.KilnLogicRuntimeTest' -Dkiln.number.parity.count=250000` | 0 | 16.7 с | `DoubleFormatter Node parity: checked=250000 mismatches=0`, `BUILD SUCCESSFUL` |
| `python3 tools/check-privacy.py` | см. финал | — | запуск последним шагом по финальному отчёту |

`./gradlew ... test` без `--rerun-tasks` дал `UP-TO-DATE` (кэш) — для честности зафиксированы прогоны с форсированной пересборкой.

## 5. Мутации

| # | Чей | Область и мутация | Команда | Exit | Результат |
| --- | --- | --- | --- | ---: | --- |
| A | ревьюер | `DoubleFormatter.java:229`: `e >= -6` → `e >= -5` | `./gradlew -p packages/runtime-logic test --no-daemon --rerun-tasks --tests 'app.kiln.logic.KilnLogicRuntimeTest'` | 1 | `numberFormattingMatchesEcmaScript` + `numberFormattingParityWithNode` (`mismatches=7`) — убита |
| B | ревьюер | `source-map.ts:64`: `m.srcCol` → `m.srcCol + 1` | `node --test packages/logic/test/differential.test.ts` | 1 | F6 упал — убита |
| 1 | автор (воспроизведена) | `DoubleFormatter.java`: `e <= 20` → `e <= 19` | та же команда | 1 | `mismatches=9` — совпадает с отчётом автора |
| 2 | автор (воспроизведена) | `DoubleFormatter.java:77`: `return "0"` → `return bits < 0 ? "-0" : "0"` | та же команда | 1 | `mismatches=1` — совпадает с отчётом автора |
| 3 | автор (не воспроизводилась дословно) | `source-map.ts`: `m.srcLine` → `m.srcLine + 1` | — | — | косвенно: мутация B на том же пути (координаты сегмента) убила F6; на чистом коде F6 зелёный с точными координатами |

Все мутации откачены (`git checkout --`), рабочее дерево чистое.

## 6. Сверка карт main↔ветка (доказательство п. 2)

Тесты карт проверяют только структуру (`stack_probe.mjs.map`: version/file/sources/непустой mappings) и F6-координаты — точное совпадение строки `mappings` со старым энкодером не покрыто. Проверено эмпирически: detached-worktree `main` (`e57ebff`) и ветка прогнали один скрипт по 149 позитивным фикстурам + F6-исходник + золотой образец (151 кейс). Результат: **147 карт идентичны после нормализации завершающих `;`** (старый код джойнил все строки, включая пустую последнюю; `toEncodedMap` завершающую пустую строку не отдаёт — по спеке это одна и та же структура: последняя строка без сегментов); 4 кейса отклонены одинаково в обоих деревьях (диагностики фикстур, требующих доп. файлов). Вызов `buildSourceMapV3` единственный (`emit-js.ts:688`): всегда один источник, `sourceIndex=0`, `sourcesContent` либо `undefined` либо одна определённая строка — вырожденные ветки нового кода (`source !== undefined`, `?? ""`) из продакшн-пути не достижимы.

## 7. Семантика `Number::toString` и API 28

- `-0` → `"0"` (ECMAScript), `NaN`, `±Infinity`, границы `1e20`/`1e21`, `1e-6`/`1e-7`, `Double.MIN_VALUE`/`fromBits(2)`/`fromBits(3)`, субнормальная граница `0x000F_FFFF_FFFF_FFFF`/`0x0010_0000_0000_0000`, `MAX_VALUE`, `1e23`, `2^53`, `nextDown(1e-6)` — все в `numberFormattingMatchesEcmaScript`, зелёные.
- Паритет с Node на 250 000 битов (спец-значения, субнормальные ±500, границы степеней 10 от −323 до 308 с ±2 ULP, степени 2 с ±1 ULP, псевдослучайные биты SplitMix64 с сидом `0x5EED_06C_2026L`) — 0 расхождений, воспроизведено ревьюером.
- `multiplyHigh`: собственная реализация сверена с `java.lang.Math.multiplyHigh` на 169 граничных парах + 10 000 случайных (`multiplyHighMatchesJvmImplementation`); в `main`-коде `Math.multiplyHigh` (API 31) не используется — только `Double.doubleToRawLongBits`, `System.arraycopy`, битовые операции (все API 1). `MathUtils.java` — чистая арифметика и таблицы, без API-вызовов. `runtime-logic` — чистый JVM-модуль (`kotlin.jvm`, toolchain 21); `Math.multiplyHigh` в тестах — только как JVM-оракл.
- `formatEcmaScript`: буферы `char[20]`/`char[32]` не переполняются (максимум: знак + 21 символ фиксированной записи при `e=20`; экспоненциальная ≤ 24).

## 8. Честность отчёта автора

| Заявление автора | Факт ревьюера |
| --- | --- |
| 250 000 значений, 0 расхождений | подтверждено: `checked=250000 mismatches=0`, exit 0 (время 16.7 с против заявленных 26 с — разброс прогонов, не расхождение) |
| 3 мутации, все убиты (exit=1) | мутации 1–2 воспроизведены дословно с теми же цифрами (`mismatches=9`, `mismatches=1`); мутация 3 косвенно подтверждена своей мутацией на том же пути |
| 149/65 фикстур прошли | `test:diff` 6/6, exit 0 |
| `pnpm test` 65/65, `typecheck` 0 ошибок | подтверждено (65/65, exit 0) |
| `pnpm install --frozen-lockfile` 0 | подтверждено (`Lockfile is up to date`) |
| «`Decimal.java` (MPL) не заимствован» | подтверждено: ссылок нет, `formatEcmaScript` — собственная реализация без `BigDecimal` |
| «MIT-шапки сохранены» | подтверждено: оба файла содержат текст MIT; `THIRD_PARTY_NOTICES.md` — тексты совпадают с оригиналами |
| Дата коммита Rhino «2026-12-20» | author-date `24ff6229` — 2026-12-19, committer-date — 2026-12-20; дата допустима как дата коммита |

## 9. Вопросы (без доказательства вреда)

1. `THIRD_PARTY_NOTICES.md` заявляет полноту («includes or depends on»), но существующие dev-зависимости (`@types/node 26.0.0`, `tsrs 7.1.0`, `vite 8.4.5` peer) в файле не перечислены. Файл новый в этом диффе, контракт покрывает только новые добавления (оба перечислены). Если файл задуман как полный реестр — отдельная задача.
2. Если в KILN-08/09 появятся золотые сравнения карт, завершающую `;` нужно нормализовать (см. раздел 6) — иначе золотые тесты будут падать на косметике.

## 10. Что не проверено

- Физические устройства/эмулятор — ограничение задачи; модуль чистый JVM, код не зависит от Android-рантайма (кроме декларации совместимости API 28, проверена статически).
- `docs/agents/check-links.py` — скрипта в репозитории Kiln нет (команда из Plasma); ссылки в изменённых документах проверены вручную, внешние URL — `curl -sIL` (200).
- Мутация автора №3 (`srcLine + 1`) не воспроизводилась дословно — заменена своей на том же пути (координаты сегмента).