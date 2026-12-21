# Поиск готовых реализаций модулей Kiln

> **Цель:** найти проекты, которые уже делают то же, что модули Kiln, проверить их исходники и решить, что можно взять целиком, что механизмом, а что только как образец.
> **Статус:** черновик
> **Обновлено:** 2026-12-22 · **Решения:** 2026-12-21, 2026-12-20, 2026-12-19
> **Связанные:** [решения](../decisions.md), [архитектура](../architecture.md), [правила документов](../agents/doc-rules.md), [логика](../dev/logic.md), [CSS](../dev/css.md), [маршруты](../dev/routes.md), [фокус](../dev/focus.md), [data-layer](data-layer-2026-12.md), [routes](routes-2026-12.md), [css-catalog](css-catalog-2026-12.md), [kiln-practice](kiln-practice-2026-12.md), [tsx-ui-compiler](tsx-ui-compiler-2026-12.md), [syntax](syntax-2026-12.md), [multiplatform](multiplatform-2026-12.md)

Код Kiln не менялся: это только обзор чужих проектов. Коммит в таблицах — HEAD на 2026-12-21/22, лицензия — из `LICENSE` выбранного коммита или из метаданных репозитория, если файла в корне нет. «Проверено» означает, что я смотрел файл исходника, а не README. Клоны лежат вне репозитория, в `/tmp/kiln-reuse/<проект>`.

Где репозиторий переехал, ссылка ведёт на текущий канонический адрес (проверено редиректом GitHub): `facebook/yoga` → [react/yoga](https://github.com/react/yoga), `necolas/react-native-web` → [react/react-native-web](https://github.com/react/react-native-web), `square/okhttp` → [lysine-dev/okhttp](https://github.com/lysine-dev/okhttp), `inlang/paraglide-js` → [generaltranslation/paraglide-js](https://github.com/generaltranslation/paraglide-js), `unplugin/unplugin` → [unjs/unplugin](https://github.com/unjs/unplugin).

## Короткий итог

- **Laydr** ([mobiletoly/laydr](https://github.com/mobiletoly/laydr), Apache-2.0) — самое близкое попадание: file-based `routes/` → сгенерированные типизированные destinations и проводка Navigation 3 для Compose и KMP. Может заменить наш генератор маршрутов на Android или дать готовый механизм; не закрывает контекст записи истории (якорь прокрутки, фокус), который Kiln сохраняет сам.
- **Soil** ([soil-kt/soil](https://github.com/soil-kt/soil), Apache-2.0) и **Kwery** ([dbjpanda/kwery](https://github.com/dbjpanda/kwery), Apache-2.0) — живые Kotlin-реализации кеша запросов в духе TanStack Query (`staleTime`, инвалидация, infinite queries, сохранение через смерть процесса у Kwery). Могут закрыть большую часть KILN-07 вместо своей разработки; API отличается от TanStack, нужен адаптер.
- **Rhino `DoubleFormatter`** ([mozilla/rhino](https://github.com/mozilla/rhino), файл под MIT) — полная реализация ECMAScript `Number::toString` на Java, 268 строк. Прямой перенос `kilnFormatNumber` в Kotlin с сохранением копирайта; это самая дешёвая и полезная находка по логике.
- **Taffy** ([DioxusLabs/taffy](https://github.com/DioxusLabs/taffy), MIT) — эталон CSS flexbox/grid на Rust с тестами; **Yoga** ([react/yoga](https://github.com/react/yoga), MIT) — C++ flexbox с Kotlin/JNI-обвязкой. Оба полезны для сверки нашего `runtime-compose` layout, но как зависимости тянут нативный код и второй движок измерений.
- **UniFFI** ([mozilla/uniffi-rs](https://github.com/mozilla/uniffi-rs), MPL-2.0) и **Pigeon** ([flutter/packages](https://github.com/flutter/packages), BSD-3-Clause) — образцы одного контракта на два языка с генерацией обеих сторон; для `invoke`-моста Kiln это готовый дизайн, но не готовая зависимость.
- **Paraphrase** ([cashapp/paraphrase](https://github.com/cashapp/paraphrase), Apache-2.0), **typesafe-i18n** ([ivanhofer/typesafe-i18n](https://github.com/ivanhofer/typesafe-i18n), MIT) и **Paraglide** ([generaltranslation/paraglide-js](https://github.com/generaltranslation/paraglide-js), MIT) — кодогенерация типизированных строк с ICU-плюрализацией; механизм переносим на наш i18next JSON.
- **Norigin Spatial Navigation** ([NoriginMedia](https://github.com/NoriginMedia/Norigin-Spatial-Navigation), MIT) и **androidx.tv.foundation `focusRestorer`** (Apache-2.0) — пространственный поиск с деревом групп и восстановление последней карточки в ряду; первый можно портировать, второй взять как инструмент.
- **Roborazzi** ([takahirom/roborazzi](https://github.com/takahirom/roborazzi), Apache-2.0) и **Paparazzi** ([cashapp/paparazzi](https://github.com/cashapp/paparazzi), Apache-2.0) закрывают golden-скриншоты Compose на JVM; Roborazzi здесь можно брать целиком как инструмент проверки.
- По частям: **Valdi** (MIT) полезен CSS-компилятором и golden-корпусом, **React Strict DOM** (MIT) — таблицей CSS-стилей в native, **KotlinPoet** (Apache-2.0), **KSP** (Apache-2.0) и **sourcemap-codec** (MIT) — инфраструктурой.

## 1. TSX → Compose и Solid/DOM (frontend, IR, эмиттеры)

| Проект | Коммит | Лицензия | Статус | Совпадение с Kiln | Где проверено | Вердикт |
| --- | --- | --- | --- | --- | --- | --- |
| [Mitosis](https://github.com/BuilderIO/mitosis) | `e320f861f344` | MIT | активен, 2026-12-17 | JSX → JSON IR → независимые генераторы целей | уже разобрано в [kiln-practice](kiln-practice-2026-12.md#mitosis) и [tsx-ui-compiler](tsx-ui-compiler-2026-12.md) | только образец: идея IR и двух генераторов; строковые фрагменты `bindings.*.code` нам не подходят |
| [Redwood](https://github.com/cashapp/redwood) | `5c49a0bcc224` | Apache-2.0 | активен, 2026-12-10 | Kotlin-схема → API → Compose-виджеты, мост Zipline | [kiln-practice](kiln-practice-2026-12.md), [data-layer](data-layer-2026-12.md) | только образец границы «схема → типы → виджеты» |
| [Zipline](https://github.com/cashapp/zipline) | `eb45ce3fadad` | Apache-2.0 | активен, 2026-12-19 | Kotlin/JS-гость в QuickJS, мост сервисов и suspend/Flow | [data-layer](data-layer-2026-12.md) | только образец моста; JS-движок в приложении запрещён [решением](../decisions.md#решения) 2026-12-20 |
| [Valdi](https://github.com/Snapchat/Valdi) | `21c20763bbda` | MIT | активен, 2026-12-20 | TS/TSX → native views, свой layout, CSS-подмножество, генерация Kotlin-дескрипторов | исходники: `compiler/companion/src/JSXProcessor.ts:79`, `compiler/compiler/Compiler/Sources/CSS/StyleSheetCompiler.swift`, `.../Generation/Kotlin/KotlinCodeGenerator.swift` | взять механизм: CSS-таблицы стилей и golden-корпус компилятора; целиком не тянуть (Bazel, C++, свой layout) |
| [Lynx](https://github.com/lynx-family/lynx) | `b5da063b2796` | Apache-2.0 | активен, 2026-12-21 | TS/JSX + CSS-подмножество → native, два потока | метаданные, [multiplatform](multiplatform-2026-12.md), [ui-runtime-overhead](ui-runtime-overhead-2026-12.md) | только образец архитектуры потоков |
| [NativeScript](https://github.com/NativeScript/NativeScript) | `3525b342e0e5` | MIT | активен, 2026-12-20 | JS/TS без собственного движка через метаданные native API | [multiplatform](multiplatform-2026-12.md), [ui-runtime-overhead](ui-runtime-overhead-2026-12.md) | только образец идеи метаданных |
| [React Native Web](https://github.com/react/react-native-web) | `ee8c70732332` | MIT | активен, 2026-12-21 | RN-примитивы → DOM + CSS | метаданные | только образец DOM-эмиттера |
| [React Strict DOM](https://github.com/react/react-strict-dom) | `d8e6d9a28a61` | MIT | активен, 2026-11-16 | веб-подобные пропсы и CSS-подмножество → native views (Yoga) | метаданные | кандидат на механизм: таблица CSS-свойств → native-стили (в исходниках не проверено) |
| [dom-expressions](https://github.com/ryansolid/dom-expressions) | `c80c6289b794` | MIT | активен, 2026-11-19 | Solid JSX → DOM-шаблоны и выражения | метаданные, [syntax](syntax-2026-12.md) | взять механизм для Solid/DOM-эмиттера |
| [Kobweb](https://github.com/varabyte/kobweb) | `6cb54fdc9ee8` | Apache-2.0 | активен, 2026-12-18 | Compose HTML: Kotlin → DOM, обратное направление | метаданные | только образец того, как Compose-подобный код ложится на DOM |
| [Compose Multiplatform](https://github.com/JetBrains/compose-multiplatform) | `68f7214b0aca` | Apache-2.0 | активен, 2026-12-18 | Compose-рантайм для web/wasm и desktop | метаданные | только образец рантайма, не компилятор TSX |
| [React Native](https://github.com/react/react-native) | `c8657fd21a3c` | MIT | активен, 2026-12-21 | TSX → native через Fabric/TurboModules | [data-layer](data-layer-2026-12.md), [ui-runtime-overhead](ui-runtime-overhead-2026-12.md) | только образец контракта JS ↔ native |

### Сильнейший: Valdi

- `JSXProcessor.ts` (1592 строки) разбирает TSX, а `Generation/Kotlin/KotlinCodeGenerator.swift` выпускает Kotlin-дескрипторы JVM-классов; CSS компилируется отдельно через `StyleSheetCompiler.swift`. То есть у Valdi та же раскладка «frontend → IR/модель → несколько целей», что и у Kiln, но цели native, а не Compose.
- **Цена перехода:** клон 255 МиБ, сборка Bazel, C++/Swift-компилятор и собственный layout. Взять целиком нельзя. Что можно: изучить формат style tree и набор golden-тестов (`tools/ci/compiler_goldens`), CSP-модель стилей и правило «CSS-ошибка с позицией исходника». Риски: MIT разрешает перенос, но код на Swift/C++ не совпадает с нашим TS-проходом.

## 2. CSS-подмножество → layout/paint Compose с паритетом Chromium

| Проект | Коммит | Лицензия | Статус | Совпадение с Kiln | Где проверено | Вердикт |
| --- | --- | --- | --- | --- | --- | --- |
| [Yoga](https://github.com/react/yoga) | `314274dac769` | MIT | активен, 2026-12-18 | CSS flexbox (и grid) на C++, Kotlin/JNI-обвязка для Android | исходники: `yoga/algorithm/FlexLine.cpp` (397), `CalculateLayout.cpp` (3262), `java/com/facebook/yoga/YogaNode.kt`, `java/jni/yogajni.cpp` | только образец/сверка; как зависимость — нативный `.so` на ABI и второй движок измерений |
| [Taffy](https://github.com/DioxusLabs/taffy) | `6552ae5054ca` | MIT | активен, 2026-12-21 | CSS block/flex/grid/float, полностью на Rust | исходники: `src/compute/flexbox.rs` (3594), `Cargo.toml` (features) | только образец: алгоритм и тесты; Rust в JVM-путь без JNI не войдёт |
| [Stretch](https://github.com/vislyhq/stretch) | `6879b9a1cf3c` | MIT | заброшен, 2023-01-26 | предшественник Taffy, flex на Rust | метаданные | не подходит: заброшен и уступает Taffy |
| [Litho](https://github.com/meta/litho) | `61fd8ea64eb0` | Apache-2.0 | активен, 2026-12-21 | декларативные Compose-подобные компоненты с Yoga-layout | метаданные | только образец интеграции Yoga в Android UI |
| [Kiwi](https://github.com/nucleic/kiwi) | `898d5cf9aa1b` | BSD-3-Clause | активен, 2026-10-30 | Cassowary constraint solver, не flexbox | `LICENSE` | не подходит для layout (другая модель); может пригодиться для ограничений размеров |
| [Flutter](https://github.com/flutter/flutter) | `eca4cad8bc74` | BSD-3-Clause | активен, 2026-12-21 | собственный layout/paint на Dart, не CSS | метаданные | только образец структуры layout-объектов |
| [Servo](https://github.com/servo/servo) | `875075355c13` | MPL-2.0 | активен, 2026-12-21 | CSS layout в Rust (Stylo/Taffy-подобные части) | метаданные | только образец; MPL на файлы |
| [Chromium](https://github.com/chromium/chromium) | `f9c94b57406f` | BSD-3-Clause | активен, 2026-12-21 | эталон паритета, против которого меряет Kiln | метаданные | не для переноса: эталон поведения, а не библиотека |
| [bento-layout](https://github.com/julia-script/bento-layout) | `9df32d1f3b81` | MIT | активен, 2026-08-03 | flexbox/grid/block на TypeScript без зависимостей | метаданные | взять образец: компактная реализация, удобно сверять с портом |
| [flexily](https://github.com/beorn/flexily) | `f23c995bec8c` | MIT | активен, 2026-12-11 | чистый JS flexbox с API, совместимым с Yoga | метаданные | взять образец для тестовых сценариев |

### Сильнейшие: Yoga и Taffy

- **Yoga.** Kotlin-обвязка (`YogaNode.kt`) ходит в C++ через JNI (`yogajni.cpp`), артефакт `com.facebook.yoga:yoga`. У нас уже есть свой CSS Flexbox Level 1 на Kotlin ([layout](../dev/layout.md)): Yoga даст меньше своих багов и grid, но добавит `.so` под все ABI, второй измерятель текста и расхождение между Compose-метриками и Yoga-метриками. **Цена:** выкинуть наш layout-рантайм, подключить нативную библиотеку, перенести фикстуры Playwright/Robolectric на Yoga-эталон; риск размера APK и TV-ABI (armeabi-v7a) высокий. Вывод: сверить наш алгоритм с `FlexLine.cpp` и их тестами, не подключать.
- **Taffy.** 3594 строки flexbox по спецификации, плюс grid/block/float и тестовые фикстуры. Чистый Rust без JVM-порта в репозитории. **Цена:** включить Rust-рантайм в Android-сборку (если ядро и так будет на Rust — это дешевле) или портировать алгоритм. Для Kiln достаточно взять их набор фикстур как эталон нашего Kotlin-порта и читать алгоритм по спорным кейсам. Риск лицензии отсутствует (MIT), риск дрейфа версий низкий.

## 3. Логика TS → Kotlin и JS-семантика на JVM

| Проект | Коммит | Лицензия | Статус | Совпадение с Kiln | Где проверено | Вердикт |
| --- | --- | --- | --- | --- | --- | --- |
| [Dukat](https://github.com/Kotlin/dukat) | `bbf905b1faf2` | **нет лицензии** (NO-LICENSE, файла в корне нет) | редко, 2025-08-13 | `.d.ts` → Kotlin external declarations | метаданные + проверка `LICENSE` | не подходит: лицензия не найдена, брать код нельзя |
| [ts2kt](https://github.com/Kotlin/ts2kt) | `d473b7597ea0` | Apache-2.0 | архив, 2019-11-05 | `.d.ts` → Kotlin-стабы | метаданные | не подходит: архивный и только объявления |
| [Karakum](https://github.com/karakum-team/karakum) | `5f490c67927a` | Apache-2.0 | активен, 2026-12-20 | TS declarations → Kotlin declarations | метаданные | только образец: типы, не тела функций |
| [type-transform](https://github.com/goldenratio/type-transform) | `f3c3a0864caa` | MIT | редко, 2025-08-02 | TS-типы → Kotlin-типы | дерево | взять образец маппинга типов |
| [xemantic-typescript-compiler](https://github.com/xemantic/xemantic-typescript-compiler) | `a16639f21cc9` | **AGPL-3.0** | активен, 2026-10-20 | TS → JS на Kotlin Multiplatform | метаданные | не подходит: AGPL, копилефт |
| [Rhino](https://github.com/mozilla/rhino) | `24ff6229c145` | MPL-2.0 (файл `DoubleFormatter.java` — MIT) | активен, 2026-12-21 | JS-семантика на JVM: `Number::toString`, `Math.round`, `parseInt` и т. д. | исходники: `dtoa/DoubleFormatter.java:84` (MIT-шапка строки 8–21), `NativeMath.java` (round, ~701–723), `ScriptRuntime.java:1246` | взять механизм: `DoubleFormatter` переносить как MIT-файл с уведомлением; `Math.round` переписать по спецификации, не копируя MPL-файл |
| [GraalJS](https://github.com/oracle/graaljs) | `f5f3de85815d` | UPL-1.0 | активен, 2026-12-21 | полный JS на JVM (Truffle) | метаданные | только образец; в приложение не тянуть (размер, JS-движок) |
| [Nashorn](https://github.com/openjdk/nashorn) | `386bda08244b` | GPL-2.0 | активен, 2026-12-12 | JS на JVM | метаданные | не подходит: GPL |
| [QuickJS-ng](https://github.com/quickjs-ng/quickjs) | `664effea99bd` | MIT | активен, 2026-12-21 | компактный JS-движок на C | метаданные | не подходит как движок (запрет JS-движка); брать тесты семантики |
| [QuickJS (Bellard)](https://github.com/bellard/quickjs) | `6daaa0f12ac4` | MIT (по `LICENSE`; API: NOASSERTION) | активен, 2026-12-16 | то же | `LICENSE` | не подходит как движок; эталон семантики |
| [Duktape](https://github.com/svaarala/duktape) | `3afa016bbe6e` | MIT | активен, 2026-09-04 | встраиваемый JS на C | метаданные | не подходит как движок; образец компактности |
| [JerryScript](https://github.com/jerryscript-project/jerryscript) | `b7069350c2e5` | Apache-2.0 | редко, 2025-10-08 | JS для embedded | метаданные | не подходит как движок |
| [Boa](https://github.com/boa-dev/boa) | `a16783b107ff` | MIT | активен, 2026-12-19 | JS на Rust | метаданные | не подходит как движок; читать тесты `Number.prototype.toString` |
| [Ryu](https://github.com/ulfjack/ryu) | `4c0618b0e44f` | Apache-2.0 | редко, 2026-02-09 | кратчайшая десятичная запись double | метаданные | взять механизм: ядро кратчайших цифр с хорошей лицензией; правила раскладки ECMAScript всё равно писать самим |
| [double-conversion](https://github.com/google/double-conversion) | `68baaf3a69d9` | BSD-3-Clause | активен, 2026-12-15 | кратчайшее преобразование и парсинг double | метаданные | взять образец парсинга/формата |
| [kotlinx.coroutines](https://github.com/Kotlin/kotlinx.coroutines) | `c4b492a719ab` | Apache-2.0 | активен, 2026-12-21 | `Deferred`, `async(start = UNDISPATCHED)`, отмена | [logic](../dev/logic.md) | взять целиком: уже основа нашего рантайма |
| [quickjs-android](https://github.com/seven332/quickjs-android) | `20a00380edb5` | Apache-2.0 | заброшен, 2021-11-06 | JNI-обвязка QuickJS для Android | метаданные | не подходит: JS-движок и заброшен |

### Сильнейший: Rhino `DoubleFormatter`

- `DoubleFormatter.toString(double)` реализует именно ECMAScript `Number::toString` (комментарий в коде), включая `-0`, `NaN`, `Infinity` и раскладку экспоненты; шапка файла (строки 8–21) даёт MIT-разрешение от Raffaello Giulietti, а весь остальной Rhino — MPL-2.0. Наши `kilnFormatNumber` и `kilnMathRound` в [logic](../dev/logic.md) можно сверить построчно с этим файлом и перенести его как отдельный MIT-файл с копирайтом, не трогая MPL-части Rhino.
- **Цена перехода:** выкинуть нашу реализацию форматирования (несколько десятков строк), добавить ~268 строк Java→Kotlin и тесты на векторах V8/Test262; риск регрессии закрывается дифференциальным стендом против Node. `Math.round` брать из Rhino нельзя без MPL — 15 строк проще переписать по спецификации (включая `-0`).
- **Альтернатива:** Ryu (Apache-2.0) для кратчайших цифр + собственные правила ECMAScript. Лицензионно чище, но дописывать раскладку придётся самим.

## 4. Запросы и кеш (следующий этап KILN-07)

| Проект | Коммит | Лицензия | Статус | Совпадение с Kiln | Где проверено | Вердикт |
| --- | --- | --- | --- | --- | --- | --- |
| [TanStack Query](https://github.com/TanStack/query) | `40991b1632e4` | MIT | активен, 2026-12-21 | эталон API: `queryKey`, `queryFn`, stale, GC, инвалидация, infinite | [data-layer](data-layer-2026-12.md) | взять целиком для веба (`@tanstack/solid-query`); на Android семантику повторять |
| [Soil](https://github.com/soil-kt/soil) | `000c624d9028` | Apache-2.0 | редко, 2026-04-20 | Kotlin Multiplatform query-кеш: `QueryClient`, `staleTime`, `invalidateQueries`, infinite | исходники: `soil-query-core/.../QueryClient.kt:13`, `QueryOptions.kt:26`, `SwrCacheInternal.kt:417`, `InfiniteQueryCommand.kt:18` | взять механизм или целиком после пробы: API SWR-подобный, нужен адаптер под TanStack-имена |
| [Kwery](https://github.com/dbjpanda/kwery) | `6602b7438ed4` | Apache-2.0 | активен, 2026-08-20 | Android server-state: dedup, invalidation, retry, mutations, persistence через смерть процесса | метаданные + внешняя документация (kwery.readthedocs.io) | взять механизм/кандидат на зависимость: ближе к нашему Android-сценарию, чем Soil |
| [useCompose](https://github.com/pavi2410/useCompose) | `ba8bebf1ab7f` | MIT | активен, 2026-11-21 | headless Compose-хуки с `useQuery`/`useMutation` в духе TanStack | метаданные | взять образец API хуков |
| [Store](https://github.com/MobileNativeFoundation/Store) | `74a5988ff1c9` | Apache-2.0 | активен, 2026-09-08 | offline-first кеш с потоками и политиками | метаданные | только образец политик кеша |
| [Ktor](https://github.com/ktorio/ktor) | `1d5a2e3c6b38` | Apache-2.0 | активен, 2026-12-21 | HTTP-клиент на Android/JVM | метаданные | взять целиком как транспорт (уже в стеке) |
| [OkHttp](https://github.com/lysine-dev/okhttp) | `bd178c3dd74b` | Apache-2.0 | активен, 2026-12-20 | HTTP-движок под `fetch` Android | метаданные | взять целиком: решение владельца о `fetch` на OkHttp |
| [Coil](https://github.com/coil-kt/coil) | `e29760107ebe` | Apache-2.0 | активен, 2026-12-20 | загрузка изображений с кешем | метаданные | образец, если картинки пойдут через адаптер |
| [Apollo Kotlin](https://github.com/apollographql/apollo-kotlin) | `ce7030fd385f` | MIT | активен, 2026-12-08 | нормализованный кеш и кодогенерация GraphQL | метаданные | только образец нормализованного кеша |

### Сильнейший: Soil

- В `QueryClient.kt:13` интерфейс с `getQuery`, `getInfiniteQuery`, `prefetchQuery`; `QueryOptions.kt:26` даёт `staleTime`, `revalidateOnReconnect`, `revalidateOnFocus`; `SwrCacheInternal.kt:417` — `invalidateQueries`, `:430` — инвалидация по активным/неактивным; `InfiniteQueryCommand.kt:18` — infinite-запросы. Есть модули `soil-query-compose` и `soil-query-receivers/ktor`, цели включают JVM/Android, JS и Wasm.
- **Цена перехода:** наш слой запросов ещё не написан, так что выкидывать нечего; придётся написать адаптер «TanStack-имена → Soil-объекты ключей» и `fetch`-ресивер на OkHttp. Риск: API ключей Soil объектный (`QueryKey`-класс), а решение владельца фиксирует форму TanStack (`queryKey`, `queryFn`); если паритет API важен, слой-обёртка всё равно нужна. Для веба Soil не нужен: там `@tanstack/solid-query` целиком.

## 5. Мост к ядру по образцу Tauri `invoke`

| Проект | Коммит | Лицензия | Статус | Совпадение с Kiln | Где проверено | Вердикт |
| --- | --- | --- | --- | --- | --- | --- |
| [Tauri](https://github.com/tauri-apps/tauri) | `5dc4023afbca` | MIT/Apache-2.0 | активен, 2026-12-21 | `invoke`-команды, типы аргументов/результата, async, Android-плагины на Kotlin | метаданные + документация плагинов | взять механизм: форма контракта и кодогенерация команд; целиком не тянуть (Rust + WebView) |
| [Wry](https://github.com/tauri-apps/wry) | `53c99f5dfa3b` | MIT/Apache-2.0 | активен, 2026-12-13 | WebView-слой Tauri | метаданные | не подходит: WebView |
| [Capacitor](https://github.com/ionic-team/capacitor) | `7e4166fe4396` | MIT | активен, 2026-12-21 | TS-интерфейс + Android `@PluginMethod`, отдельный web-плагин | [data-layer](data-layer-2026-12.md) | только образец регистрации плагинов |
| [UniFFI](https://github.com/mozilla/uniffi-rs) | `2e66b4d8e031` | MPL-2.0 | активен, 2026-12-21 | Rust-контракт → Kotlin/Swift/Python-биндинги + JNI | исходники: `uniffi_bindgen/src/bindings/kotlin/templates/*.kt` (42 шаблона), `uniffi-bindgen-kotlin-jni` | взять механизм: один контракт → обе стороны; MPL на файлы шаблонов |
| [Pigeon](https://github.com/flutter/packages/tree/main/packages/pigeon) | `c3dd5a7d1035` | BSD-3-Clause | активен, 2026-12-21 | Dart-спецификация → Dart/Kotlin/ObjC/Swift код, типизированные каналы | метаданные + README пакета | взять механизм: компактная генерация обеих сторон без runtime-магии |
| [jni-rs](https://github.com/jni-rs/jni-rs) | `f396f5a9d215` | MIT/Apache-2.0 | активен, 2026-12-15 | безопасная JNI-обвязка Rust ↔ JVM | метаданные | взять целиком, если ядро на Rust и нужен JNI |
| [Electron](https://github.com/electron/electron) | `54b8578b4db6` | MIT | активен, 2026-12-21 | IPC между JS и native | метаданные | только образец IPC; не подходит по размеру |
| [Zipline](https://github.com/cashapp/zipline) | `eb45ce3fadad` | Apache-2.0 | активен, 2026-12-19 | мост Kotlin-хоста и гостя, сервисы, suspend/Flow | [data-layer](data-layer-2026-12.md) | только образец владения сервисом; движок запрещён |
| [FlatBuffers](https://github.com/google/flatbuffers) | `0eece1ac88cc` | Apache-2.0 | активен, 2026-12-15 | схема → типы для нескольких языков, zero-copy | метаданные | взять образец схемы контракта; для маленьких вызовов тяжеловат |
| [Gobley](https://github.com/gobley/gobley) | `8f9108f637f0` | MPL-2.0 | активен, 2026-10-02 | UniFFI-биндинги для Kotlin Multiplatform | метаданные | только образец KMP-обвязки; MPL |
| [uniffi-kmp-bindings](https://github.com/UbiqueInnovation/uniffi-kotlin-multiplatform-bindings) | `916c9adbdca1` | MPL-2.0 | активен, 2026-12-17 | Gradle-плагин генерации KMP-биндингов из Rust | метаданные | только образец Gradle-интеграции; MPL |

### Сильнейший: UniFFI

- Контракт задаётся один раз (UDL или proc-macro), из него генерируются Kotlin-обёртки (`Types.kt`, `TopLevelFunctionTemplate.kt`, ещё 40 шаблонов) и JNI-слой (`uniffi-bindgen-kotlin-jni`). Это ровно идея Kiln: `invoke` с типами аргументов/результата, async и ошибками, но у нас контракт узкий и свой, а не весь Rust-ABI.
- **Цена перехода:** взять целиком нельзя (MPL-2.0 на файлы шаблонов, Rust-процесс, Gradle-плагин, генерируемый JNI). Механизм, который стоит скопировать: единый IDL, проверка типов на обеих сторонах, генерация кода в build-каталог, сериализация значений через `kotlinx.serialization`. Риск: MPL требует, чтобы изменённые MPL-файлы оставались MPL; Kiln пока без лицензии, поэтому прямые правки шаблонов нежелательны.

## 6. i18next → Kotlin/JS с `Intl.PluralRules`/ICU

| Проект | Коммит | Лицензия | Статус | Совпадение с Kiln | Где проверено | Вердикт |
| --- | --- | --- | --- | --- | --- | --- |
| [i18next](https://github.com/i18next/i18next) | `696d1215f645` | MIT | активен, 2026-12-20 | формат JSON, суффиксы плюрализации, интерполяция — наш вход | [i18n](../dev/i18n.md) | взять образец парсинга и правил; в рантайм не тянуть (Kiln компилирует строки) |
| [i18next-android](https://github.com/i18next/i18next-android) | `66ff56fcff5b` | MIT | заброшен, 2015-09-11 | JSON i18next на Android | метаданные | взять образец формата; код устарел |
| [Lingui](https://github.com/lingui/js-lingui) | `598257248879` | MIT | активен, 2026-12-21 | извлечение и компиляция сообщений, ICU | метаданные | взять механизм каталога и компиляции |
| [typesafe-i18n](https://github.com/ivanhofer/typesafe-i18n) | `462f71180c89` | MIT | редко, 2026-02-11 | генерация типизированных функций из словаря, плюрализация | метаданные | взять механизм кодогенерации |
| [Paraglide](https://github.com/generaltranslation/paraglide-js) | `4a4fa174e0d5` | MIT | активен, 2026-12-17 | компиляция сообщений в ES-модули без рантайма | метаданные | взять механизм: строки → функции, tree-shaking |
| [FormatJS](https://github.com/formatjs/formatjs) | `95272b789b2a` | MIT (по `package.json` пакетов; `LICENSE` в корне не найден) | активен, 2026-12-21 | ICU MessageFormat, `Intl.PluralRules`-полифиллы | метаданные | взять образец ICU-парсера |
| [messageformat](https://github.com/messageformat/messageformat) | `54caa72b6d6e` | MIT | активен, 2026-11-09 | парсер и компилятор ICU | метаданные | взять образец грамматики ICU |
| [Fluent.js](https://github.com/projectfluent/fluent.js) | `9a925d2a38b8` | Apache-2.0 | активен, 2026-01-10 | альтернативный формат локализации | метаданные | не подходит: наш формат решён как i18next |
| [Paraphrase](https://github.com/cashapp/paraphrase) | `beb405f7564a` | Apache-2.0 | активен, 2026-12-18 | Gradle-плагин: ICU-строки Android → типизированные Kotlin-форматтеры + Compose | исходники: `plugin/.../ResourceWriter.kt:84` (`toFunSpec`), `runtime/.../FormattedResources.kt` | взять механизм: парсер ICU + KotlinPoet-генератор; вход заменить с XML на i18next JSON |
| [ICU4X](https://github.com/unicode-org/icu4x) | `4639de97f45b` | MIT | активен, 2026-12-21 | CLDR-плюрализация и форматирование без тяжёлого ICU | метаданные | только образец; на Rust, для Android есть системный ICU |
| [ICU4J](https://github.com/unicode-org/icu) | `3c0552eff408` | Unicode-3.0 (по `LICENSE`) | активен, 2026-12-18 | `Intl.PluralRules`/`MessageFormat` на JVM | `LICENSE` | не брать целиком: размер APK; Android API 24 уже даёт ICU |
| [LocoLaser](https://github.com/PocketByte/LocoLaser) | `5ab2d30104fc` | Apache-2.0 | активен, 2026-07-19 | импорт i18next JSON и других форматов в Android/iOS-ресурсы | метаданные | взять образец входного формата |

### Сильнейший: Paraphrase

- `ResourceWriter.kt` строит `FunSpec` для каждой строки через KotlinPoet (`:84`), добавляет Int-перегрузки (`:71`) и генерирует `FormattedResources` с типами аргументов, выведенными из ICU. Это совпадает с нашим требованием «ключи и параметры типизированы, без библиотеки в рантайме».
- **Цена перехода:** выкинуть наш будущий генератор строк; заменить Android-`strings.xml`-парсер на i18next JSON (вложенные ключи, суффиксы `_one/_few/_many/_other`); оставить KotlinPoet-часть. Риск: у Paraphrase плюрализация идёт через ICU-сообщения, а у нас суффиксы i18next + CLDR; потребуется свой резолвер форм (Android ICU/`Intl.PluralRules`), Paraphrase его не даёт.

## 7. Маршруты file-based в стиле TanStack Router → Navigation 3

| Проект | Коммит | Лицензия | Статус | Совпадение с Kiln | Где проверено | Вердикт |
| --- | --- | --- | --- | --- | --- | --- |
| [Laydr](https://github.com/mobiletoly/laydr) | `f7affdaf2824` | Apache-2.0 | активен, 2026-10-12 | `routes/` → типизированные destinations, path builders, Nav3-проводка для Compose/KMP | исходники: `laydr-codegen/.../LaydrCodegen.kt:20`, `RouteGraphNav3Generator.kt` (351), `docs/user/navigation/state.md:14` | взять механизм или зависимость: самое близкое к нашему маршруту; контекст истории дописать самим |
| [compose-destinations](https://github.com/raamcosta/compose-destinations) | `c0741f827b8d` | Apache-2.0 | редко, 2025-10-12 | KSP-генерация destinations из аннотаций, nav graph | исходники: `compose-destinations-ksp/.../Processor.kt:38` | взять механизм KSP-генератора; не зависимость: Navigation Compose 2 противоречит решению о Navigation 3 |
| [Voyager](https://github.com/adrielcafe/voyager) | `74d2e4576841` | MIT | активен, 2026-06-06 | стек экранов и восстановление состояния | [routes](routes-2026-12.md) | только образец |
| [Decompose](https://github.com/arkivanov/decompose) | `db3606bb3ec8` | Apache-2.0 | активен, 2026-12-11 | компонентные стеки, сериализация, жизненный цикл | [routes](routes-2026-12.md) | только образец модели жизненного цикла |
| [Appyx](https://github.com/bumble-tech/appyx) | `910f6c9a04ef` | Apache-2.0 | редко, 2025-05-15 | дерево навигации и переходы | [routes](routes-2026-12.md) | только образец |
| [Navigation 3](https://github.com/androidx/androidx) | `0eafd9ecd4fe` | Apache-2.0 | активен, 2026-12-21 | `NavDisplay`, back stack, entry provider, сохранение | [routes](../dev/routes.md), [routes](routes-2026-12.md) | взять целиком: уже выбранная основа Android-маршрутов |
| [TanStack Router](https://github.com/TanStack/router) | `3be9ae0c1a73` | MIT | активен, 2026-12-20 | file-based route tree, типизированные path/search, генератор | [routes](routes-2026-12.md) | взять механизм: форма дерева и типизация параметров; веб-рантайм свой |
| [Solid Router](https://github.com/solidjs/solid-router) | `7347290a6440` | MIT | активен, 2026-11-20 | роутер Solid для веб-цели | [routes](routes-2026-12.md) | взять образец веб-истории |

### Сильнейший: Laydr

- `LaydrCodegen.kt:20` (`generateRouteGraph`) сканирует `routes/`-дерево и генерирует route map, typed paths и Nav3 entry provider; `RouteGraphNav3Generator.kt` (351 строка) выпускает проводку `NavDisplay`. `docs/user/navigation/state.md:14` прямо говорит: восстановление стека возвращает идентичность destination, а не состояние экрана; контекст (прокрутка, фокус, ввод) остаётся за приложением.
- **Цена перехода:** если взять Laydr зависимостью, выкинем наш генератор `routes.json`/`Routes` на Android и получим Nav3-проводку; останется наш `saveContext`/`restoreFocus` (Kiln хранит якорь прокрутки и ключ фокуса на запись, [routes](../dev/routes.md)). Несовпадение модели: у Laydr маршрут — каталог с `Route.kt`, `Screen.kt`, `Layout.kt`, а у Kiln файлы маршрутов тонкие, экраны живут в доменных папках; Laydr это не поддерживает напрямую. Search-параметров в форме TanStack в README Laydr не видно (не проверено в кодогенераторе). Риск: Gradle-плагин + KMP-артефакты и версия Nav3 должны совпасть с нашей; Apache-2.0 совместим с любым будущим выбором лицензии Kiln.

## 8. Фокус ТВ (пространственная навигация, восстановление фокуса в ряду)

| Проект | Коммит | Лицензия | Статус | Совпадение с Kiln | Где проверено | Вердикт |
| --- | --- | --- | --- | --- | --- | --- |
| [Norigin Spatial Navigation](https://github.com/NoriginMedia/Norigin-Spatial-Navigation) | `fa336cd33017` | MIT | активен, 2026-11-17 | дерево групп, геометрический поиск, память последней карточки, React/RN-обёртки | исходники: `packages/core/src/SpatialNavigation.ts` (2051), `:1089` `smartNavigate`, `:1401` `lastFocusedChildKey` | взять механизм: порт алгоритма поиска и памяти под наш Kotlin/DOM-рантайм |
| [BBC LRUD](https://github.com/bbc/lrud) | `92c050db5294` | Apache-2.0 | заброшен, 2023-06-27 | явное дерево узлов, направленный обход, overrides, выравнивание индексов | исходники: `src/index.ts:35` (`class Lrud`), `registerOverride`, `index-align` | взять образец: overrides и выравнивание; код на TS, старый |
| [js-spatial-navigation](https://github.com/luke-chang/js-spatial-navigation) | `b3539758b31d` | MPL-2.0 | заброшен, 2022-03-02 | DOM-ориентированный spatial focus с секциями | метаданные | только образец; MPL и заброшен |
| [WICG Spatial Navigation](https://github.com/WICG/spatial-navigation) | `294a273d7b88` | W3C Software and Document License | спецификация, 2026-03-23 | стандарт CSS spatial navigation | `LICENSE.md` | только образец спецификации: поведение, не код |
| [BBC TAL](https://github.com/bbc/tal) | `0b9723fd291e` | Apache-2.0 (по `LICENSE`) | поддержка прекращена, 2023-10-16 | TV Application Layer: фокус, пульт, жизненный цикл | `LICENSE`, [ui-runtime-overhead](ui-runtime-overhead-2026-12.md) | только образец границы «UI ↔ host» |
| [jamesplease/focus](https://github.com/jamesplease/focus) | `1f900907104f` | MIT | заброшен, 2020-08-17 | FocusNode-дерево и LRUD для React TV | метаданные | только образец простой модели узлов |
| [Lightning TV core](https://github.com/lightning-tv/core) | `818418b85caa` | Apache-2.0 | активен, 2026-05-18 | интеграция renderer и Solid/Vue, фокус в примитивах | метаданные | только образец |
| [androidx.tv.foundation](https://github.com/androidx/androidx) | `0eafd9ecd4fe` | Apache-2.0 | активен, 2026-12-21 | `Modifier.focusRestorer` — возврат к последней карточке ряда, `focusGroup` | документация androidx.tv.foundation (исходник по известным путям не найден) | взять целиком как Android-инструмент; наш shelf-memory по документации повторяет его поведение |

### Сильнейший: Norigin

- В `SpatialNavigation.ts` ядро на 2051 строку: `smartNavigate` (`:1089`) ищет следующую цель по геометрии и направлениям, а `lastFocusedChildKey` (`:1401`–`:1420`) восстанавливает последний элемент группы. Это совпадает с нашими режимами `shelf-memory` и `grid-column` из [focus](../dev/focus.md).
- **Цена перехода:** выкинуть нашу Kotlin-реализацию поиска? Не стоит: у нас уже есть LayoutNode-геометрия в Compose, а Norigin измеряет DOM-прямоугольники. Дешевле портировать его правила (приоритет направленного кандидата, углы, группы, запоминание ребёнка) и добавить их в наши фикстуры `spec/focus/scenarios`. Риски: у Norigin нет семантики `leaving`, `anchor`-узла и Back-слоёв; виртуализация списков проверяется отдельно. Лицензия MIT позволяет и прямой перенос с уведомлением.

## 9. Инфраструктура: golden-скриншоты, source maps, Gradle/Vite-плагины

| Проект | Коммит | Лицензия | Статус | Совпадение с Kiln | Где проверено | Вердикт |
| --- | --- | --- | --- | --- | --- | --- |
| [Roborazzi](https://github.com/takahirom/roborazzi) | `27775c914a32` | Apache-2.0 | активен, 2026-12-21 | JVM-скриншоты Compose через Robolectric Native Graphics, сравнение с эталоном | README + модули `roborazzi-compose`, `roborazzi-painter`, `roborazzi-junit-rule` | взять целиком как инструмент golden-проверок |
| [Paparazzi](https://github.com/cashapp/paparazzi) | `9860b5e6285c` | Apache-2.0 | активен, 2026-12-21 | рендер Compose на JVM без устройства | метаданные | взять образец или альтернативу Roborazzi |
| [androidx screenshot testing](https://github.com/androidx/androidx) | `0eafd9ecd4fe` | Apache-2.0 | активен, 2026-12-21 | Compose Preview Screenshot Testing от Google | метаданные | взять образец интеграции с Gradle |
| [KSP](https://github.com/google/ksp) | `2549ac3d879f` | Apache-2.0 | активен, 2026-12-21 | символический процессор Kotlin для генерации кода | метаданные | взять целиком как основу кодогенерации в Gradle |
| [Wire](https://github.com/square/wire) | `f8f2420ef1c2` | Apache-2.0 | активен, 2026-12-16 | схема → Kotlin-типы, Gradle-плагин, компилятор | метаданные | взять образец Gradle-плагина внешнего компилятора |
| [sourcemap-codec](https://github.com/jridgewell/sourcemap-codec) | `363fb9bea579` | MIT | редко, 2025-06-28 | кодирование/декодирование Source Map v3 | метаданные | взять целиком для JS-карт |
| [unplugin](https://github.com/unjs/unplugin) | `716aae104deb` | MIT | активен, 2026-12-15 | единый плагин для Vite/Rollup/Webpack | метаданные | взять целиком как каркас Vite-плагина |
| [Vite](https://github.com/vitejs/vite) | `52ae00d49dfe` | MIT | активен, 2026-12-21 | dev-сервер и сборка веб-цели | метаданные | взять целиком (уже в стеке) |
| [KotlinPoet](https://github.com/square/kotlinpoet) | `17d9d39a4699` | Apache-2.0 | активен, 2026-12-19 | генерация Kotlin-кода из IR | метаданные | взять целиком: эмиттер Compose и логики |
| [Kotlin](https://github.com/JetBrains/kotlin) | `c213c110333f` | Apache-2.0 (по `license/README.md`) | активен, 2026-12-21 | компилятор, source maps для Kotlin/JS | метаданные + `license/README.md` | взять целиком: язык и сборка |

### Сильнейший: Roborazzi

- README прямо описывает screenshot testing на JVM через Robolectric Native Graphics, поддерживает Compose, сравнивает себя с Paparazzi и имеет модули `roborazzi-compose`, `roborazzi-painter` и JUnit rule. Наш стенд уже использует Robolectric для layout и Playwright/Chromium для эталонов ([layout](../dev/layout.md)), но для скриншотов Compose Roborazzi даёт запись/сравнение без устройства.
- **Цена перехода:** добавить зависимость и Gradle-конфигурацию, заменить ручной рендер bitmap на rule Roborazzi, закоммитить эталоны. Риски: версия Robolectric Native Graphics и шрифтов должна совпадать с нашим Inter-набором, иначе текстовые эталоны поплывут; на CI нужны те же JVM/шрифты. Диск и время сборки вырастут, но меньше, чем от эмулятора.
- Для Kotlin-source-map нашей sidecar-карте (`*.kt.map.json`, [logic](../dev/logic.md#5-карты-исходников)) готовой библиотеки не найдено: `sourcemap-codec` закрывает только JS-формат, Kotlin/JS source maps даёт сам компилятор.

## Что не удалось проверить

- **June Query** (`io.github.bhargavandhe:june-query-*`, Maven Central, MIT): GitHub-репозиторий не найден, исходники не читал.
- **flexbox-kotlin** (`j0yhq/flexbox-kotlin` по каталогу klibs.io): GitHub отдаёт 404, существование и лицензия не подтверждены.
- **AlphaTab transpiler** (TS → Kotlin/C#): репозиторий по имени `alphatab/alphaTab` не найден, не проверен.
- **`androidx.tv.foundation` FocusRestorer**: API подтверждён документацией, но исходник по предполагаемым путям в `androidx/androidx` не найден; поведение по коду не проверено.
- **WebKit**: в корне нет файла лицензии, смешанная лицензия по файлам не проверена; поэтому в таблицу не включён.
- **React Native, Lynx, NativeScript, Valdi (рантайм)**: метрики задержек, PSS и старта не снимались; это не аппаратная проверка.
- **Chromium/Servo/Flutter**: не клонировал и не читал реализацию layout; они в таблицах только как эталоны/образцы.
- **Порты Yoga/Taffy на JVM**: живого поддерживаемого чистого JVM-порта не нашёл; ближайшее — JNI-обвязка Yoga. Это стоит считать отрицательным результатом поиска, а не доказательством отсутствия.

## Открытые вопросы

Q1. Брать ли Laydr зависимостью или только механизмом: решит владелец после пробы на нашем дереве маршрутов (у Laydr маршрут-каталог против тонких файлов Kiln).
Q2. Soil или Kwery для Android-слоя запросов: нужен паритет с API TanStack Query на вебе; сравнить на одинаковых сценариях `staleTime`, инвалидации и infinite.
Q3. Переносить ли Rhino `DoubleFormatter` как MIT-файл или реализовать Ryu + правила ECMAScript: зависит от выбранной лицензии Kiln и допустимости MIT-файла в дереве.
