# Логика UI и слой данных Kiln

> **Цель:** согласовать границу адаптеров Plasma, контракт модулей и переносимый профиль TypeScript для запросов.
> **Статус:** на обсуждении с владельцем
> **Обновлено:** 2026-12-21 · **Решения:** 2026-12-21, 2026-12-20, 2026-12-19
> **Связанные:** [решения](../decisions.md), [архитектура](../architecture.md), [синтаксис](syntax-2026-12.md), [практика компиляторов](kiln-practice-2026-12.md), [предыдущее исследование ядра](tsx-ui-compiler-2026-12.md#4-порт-ядра)

Kiln определяет, какие данные запрашивать, когда обновлять и повторять запрос, как собирать результат и как показывать его на экране. Адаптер предоставляет операцию, которую можно вызвать независимо от экрана. Он отвечает за связь с платформой и инварианты домена, включая атомарность записи, полномочия профиля, срок жизни воспроизведения и протокол синхронизации. На Android общий TS/TSX компилируется напрямую в Kotlin и Compose, на вебе в JS и Solid 2.0. Предложения о снимках из Kotlin-контроллеров в §6 черновика и прежних исследованиях заменены [решением владельца от 2026-12-21](../decisions.md#решения).

## 1. Слои Plasma и предлагаемая граница

Снимок Plasma `fa2414bac3cf6a45141708d249af7594aab704c7`. Источники инвентаря — `settings.gradle.kts`, манифесты Gradle и исходники, плюс `docs/04-architecture.md`, `03-stack.md`, `14-sync.md`, `22-sync-contract.md`, `29-recommendations.md`, `30-profiles.md`, `32-search-plan.md` Plasma. `data` не зарегистрирован как модуль Gradle, прикладные репозитории лежат в `app-tv`. `services` хранит манифест сервисов и его подпись, реализация лежит в `app-tv/data/services`. Jellyfin — спецификация после R1 (`docs/08-jellyfin.md`), хост расширений запланирован на R3 согласно плану регистрации провайдеров (`docs/07-extensions.md`, `04-architecture.md`); в снимке нет их production-клиентов. Встроенные адаптеры Jackett/JacRed есть.

Метрика — количество отслеживаемых production-файлов Kotlin и физических строк с пустыми строками и комментариями. Для манифеста отдельно включён JSON. Исключены тесты, сгенерированный код, ресурсы, подпись манифеста, внешние движки и бинарные библиотеки. Пути `app-tv` ниже сокращены относительно `app-tv/src/main/kotlin/app/plasmatv/tv`. Подмножества с пересечениями явно указаны, объём относится к существующим файлам, объём переноса оценивается отдельно.

| Слой и охват | Файлы / строки | Зависимости, конкурентность, состояние | Предлагаемая граница |
| --- | ---: | --- | --- |
| Экранная логика: `CatalogViewModels`, `catalog/{BrowseViewModels,SearchViewModel}`, `home/{CatalogFeed,HomeRows,HomeRowHold,UpNext}`, `details/{SeasonEpisodes,DetailsWatch}`, `FavoritesModel`, `ProfileSettingsModel`, `TorrServerSettingsViewModel`, `sync/{SyncIndicatorController,SyncSheetState}` | 14 / 3 384 | AndroidX ViewModel, Compose и корутины; jobs, `StateFlow`, наблюдение истории и настроек, буферы страниц в памяти | В Kiln выбор и запуск запросов, объединение рядов, проекции DTO в карточки, фильтры UI, фокус и намерения. Чтение состояния плеера и другие возможности по портам. |
| Экранный Compose целиком (`app-tv/ui`, включает 14 выше) и библиотека `ui/design` | 92 / 19 106 и 27 / 4 502 | AndroidX/Compose; `remember`, эффекты, сбор Flow; фокус и состояние слотов | UI переносится в TSX с портами ввода и платформенных поверхностей. Эти числа показывают охват UI, включая разметку. |
| Репозитории и кеш каталога: `core/catalog`, `data/home`, `FreshReadCache`, `CatalogCacheReset` | 5 / 998 | JVM, корутины; `CachingCatalogProvider` держит записи и in-flight в памяти, наблюдения и фоновые загрузки; первый экран читает сохранённую страницу через Room `RecoStore`; `FreshReadCache` для свежих чтений держит окно в памяти | В Kiln политика экранного кеша, coalescing запросов экрана, stale/refresh и инвалидация. При миграции существующий общий кеш совместно обслуживает Kotlin-потребителей. Room, старый формат, операции чтения и очистки остаются за адаптером. |
| TMDB: `providers/catalog/tmdb` | 5 / 1 103 | JVM, OkHttp, сериализация, suspend; DTO провайдера, transport/failover, кеш жанров через `TmdbGenreStore`, выбор маршрута на границе с сервисным манифестом | Сначала `catalog` с операциями «секции», «страница», «детали». В Kiln превращение доменного DTO в карточку и политика экрана. Провайдерский JSON, ключи и сетевой failover остаются внутри адаптера. Прямой TS-клиент возможен для будущего API с одинаковыми полномочиями на обеих платформах. |
| Поиск раздач: `core/torrent-search`, два `providers/torrent-search` | 10 / 1 109 | JVM, OkHttp, корутины; `DefaultSearchCoordinator` координирует запросы и хранит кеш, адаптеры нормализуют ответы серверов | В Kiln выбранная вкладка, debounce, автозапуск поиска по действию UI, сортировка для показа и retry. В адаптере совместимость dialect/ответов, доступ к endpoint и сценарий доменного поиска, который нужен также плееру и пульту. |
| Сетевые примитивы: `core/network` | 5 / 361 | JVM, OkHttp, suspend; отмена вызова, гонка хостов, тайминги и счётчики; есть служебная проверка подписи | Физический HTTP и сетевые ограничения за портом. Управление запросами приложения ведёт Kiln. |
| Room, история, избранное: `HistoryDatabase`, `WatchHistory`, `WatchStates`, `ProgressPolicy`, `FavoritesRepository` | 5 / 1 146 | Android Room/DataStore, IO и Flow; профильные прогресс и отметки, транзакции журнала, обложки избранного в DataStore; адаптация к текущему профилю | В Kiln выдача истории, подписи, выбор и повтор обогащения карточек. В `history`/ `favorites` доменные чтения и запись намерения транзакцией. Нативный writer плеера фиксирует профиль сессии. |
| Рекомендации: `data/recommendations` | 8 / 1 081 | Room `RecoStore`, корутины фонового пересчёта, Mutex/Flow; профильный вкус, индекс коллекций и кеш рекомендаций, данные о выходе серий | Сначала доменная модель рекомендаций и фоновый расчёт за портом, в Kiln правила показа и ранжирование жанровых рядов для данного экрана. Перенос чистого расчёта отдельно после инвентаря его фоновых потребителей. |
| Синхронизация: `core/sync`, production в `providers/sync`, `data/sync`, `RoomSyncEventLog`, `SharedSyncStore`, `SyncStateStorage`, `PlasmaSync{Discovery,Settings}`, `SharedData` | 60 / 7 871 | Kotlin/JVM, OkHttp, Room и Android lifecycle/discovery в обвязке; suspend, Flow статуса, scheduler; журналы, курсоры, generations, snapshots и merge | В Kiln индикация свежести, экран настройки/первичного выбора и команды пользователя. В `sync` журнал, протокол, доставка, конфликты, выбор направления как транзакция и фоновое догоняние вне экрана. Один владелец записи на платформе. |
| OAuth внутри предыдущей строки: три `*OAuth`, `DeviceAuth{,Session}`, четыре vault, `SignInSession`, `AndroidCredentialFile` | 10 / 821 | JVM HTTP/хранилище учётных данных, Android-обвязка, suspend/polling; lifecycle попыток и refresh в сервисе | В Kiln QR, таймер показа, отмена и повтор сценария. Адаптер даёт одноразовый challenge, состояние и команду отмены; хранит токены, делает refresh и обрабатывает завершение входа. |
| Движок: `engine/embedded`, `engine/torrserver`, `TorrentEngine.kt` | 16 / 1 592 | Embedded — Android foreground service, IPC и собственный backend; TorrServer — JVM/OkHttp. Suspend-операции, владение сессией/ресурсами, статистика конкретной раздачи | В `torrents` регистрация, метаданные, обработка стримов, сетевые параметры и очистка. В Kiln выбор файла, подстановка названия и отображение прогресса. Внешний TorrServer и embedded реализуют один доменный порт. |
| Воспроизведение: `app-tv/playback` | 37 / 6 271 | Android, Media3, Surface, track/renderers, callback и корутины; live controller и держатель сессий. `PlaybackScreen` занимает 831 строку внутри объёма | В `player` поверхность, буферы, дорожки, декодеры и жизненный цикл сессии. Kiln ведёт оверлей, действия и экранное представление состояния. |
| Профили: `data/profile` и `core/model/Profile.kt` | 6 / 728 | Room, Android clock и системный Watch Next; `CurrentProfile.id` в StateFlow, сериализация выбора через Mutex, durable профиль/метаданные | В Kiln онбординг, меню и переходы. В `profiles` атомарный выбор, проверка ПИН, хранение, ревизия и уведомления. Переход на новую область UI использует единый снимок контекста. |
| Настройки: `SettingsRepository`, `EngineSettings`, `PlayerBuffer`, `SearchServer{Settings,Storage}`, `SecretStore`, `OriginSecrets`, `Tmdb{Credential,Sources}`, `TorrServerTarget` | 10 / 1 456 | Android DataStore/Room, Flow, раздельные device/shared и секретные значения; маппинг части настроек в Android string resources | В Kiln форма, i18n, черновик и видимость полей. В `settings` типизированные чтение и patch, валидация для всех клиентов, журнал, migrations и доступ к секретам. |
| Сервисы: `data/services` и `services/services.json` | 8 / 783 | OkHttp, Android DataStore, suspend; версия и кеш манифеста, разрешение маршрутов для TMDB и картинок | Проверка и получение манифеста, proxy/failover в адаптерах. В Kiln отображение доступных сервисов и выбор пользователя. |

Все файлы `app-tv/data` вместе — 67 / 8 606. Команда инвентаря перечисляла `git ls-files -z`, сопоставляла пути с охватом строк таблицы и суммировала `len(Path(path).read_bytes().splitlines())`; группы профиля и движка включали указанный контракт из `core/model`. Версии текущего снимка по `gradle/libs.versions.toml`: Kotlin 2.4.21, Coroutines 1.11.0, OkHttp 5.5.1, Room 2.8.5, DataStore 1.3.0, Media3 1.11.1. `remote-web` и `remote/server` обслуживают существующий пульт. Его привязка к активному профилю ТВ и сериализация изменений учитываются при миграции; веб-цель Kiln потребует собственных адаптеров.

Главная показывает, где провести границу. `HomeViewModel.configure/loadRows` снимает настройки на одну загрузку целиком. `CatalogFeed` управляет стартом четырёх рядов, подгружает два впереди фокуса с максимумом трёх одновременных запросов, запрашивает страницу за шесть карточек до края, удерживает обновление ряда под фокусом и выставляет отдельный retry хвоста. Первая страница на диске свежа час, пригодна до семи суток. После порога 8192 удерживаемых карточек догрузка продолжается в ряду с фокусом, уже виденные карточки сохраняются. `HomeRowHold` учитывает вставку рядов истории/рекомендаций и смещение фокуса, а `AppContainer.catalogConfiguration` учитывает язык, источник/маршрут, манифест и эффективную учётную конфигурацию. В Kiln эти правила нужны как политика главы приложения. Старое чтение первого экрана сохраняется через порт кеша, для очистки используется существующий механизм; timestamp, схема и область записи передаются вместе с данными. Временное двойное кеширование отслеживают по счётчикам запросов: по мере миграции у каждой операции один владелец свежести и один владелец in-flight.

Два других возможных среза границы: выставить отдельные методы для каждой операции Room/HTTP и перенести весь домен в TS, либо выставить уже готовые ряды экрана. Первый потребует одновременно замены протоколов, миграций и фоновых задач; второй оставляет правила главной в платформенном коде. Порты каталога, истории и рекомендаций полезны также карточке, поиску и плееру. Критерий размера порта — его операции можно тестировать с экраном другого типа или без UI.

### HTTP и веб

| Вариант | Что у автора Kiln | Что делает платформа | Цена |
| --- | --- | --- | --- |
| Доменные порты + ограниченный `http` по необходимости | TS выбирает операцию, валидирует общедоступный JSON при общем TS-клиенте, ведёт состояние и кеш. `http.request(originId, request)` только для согласованных источников | Android использует существующий OkHttp, веб — `fetch` или авторизованный backend того же origin. Origins, таймаут, отмена тела, credentials и redirects по явной политике. | Общий переносимый контракт меньше Fetch API; нужен профиль совместимости и тест адаптеров. |
| TS API `fetch` | Знакомый браузерный API и возможность переиспользовать часть клиентского кода | Веб передаёт в Fetch API, Android воспроизводит выбранную семантику на OkHttp/Ktor: `Request`, `Response`, `Headers`, чтение тела, AbortSignal, credentials и redirects | Полная модель включает streams, одноразовое чтение, cookies, ошибки CORS и разный доступ к частной сети. Под тем же именем ограниченный API даёт ложные гарантии о переносимости. [Fetch API](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch) |

Предложение для Home — `catalog` поверх существующего TMDB-клиента, отдельно доказать браузерный путь. Если нужен общий TS-клиент публичного JSON, добавить маленький `http`: GET/POST, ограниченное UTF-8 тело, код статуса и allowlist заголовков, явные таймаут и отмена при чтении тела. Кеширование и повторы запросов UI задаёт Kiln. HTTP 4xx/5xx поступает как статус, транспортный сбой как типизированный результат. Политика браузера применима даже к простому запросу; ни Kotlin, ни кодогенерация не предоставят вебу тот же доступ к LAN, провайдерским ключам и ресурсам, которые браузер блокирует по правилам mixed content или CORS. Для Tizen/webOS проверить реальные версии браузеров и доступ к сети. На этапе выбора веб-адаптера определить серверную реализацию там, где нужны серверные учётные данные или доступ через разрешённый origin, или показать отсутствие возможности. Для истории отдельно выбрать синхронизируемый backend либо локальную историю адаптера IndexedDB. Веб-эквивалент встроенного torrent backend и системного Watch Next не подтверждён (см. Q4).

## 2. Отраслевая практика

Здесь версии фиксируют просмотренные примеры. Источники описывают способы задавать контракт, управлять запросами и компилировать ограниченный исходный язык.

| Проект | Что проверено по источнику | Применение к Kiln |
| --- | --- | --- |
| React Native 0.82, TurboModules | Спецификация TS/Flow `Spec extends TurboModule` называется в Codegen, создаётся нативный класс спецификации, реализация подключается по имени. Отдельно типизированный `EventEmitter<T>` и снятие подписки. [Введение 0.82](https://reactnative.dev/docs/0.82/turbo-native-modules-introduction), [события 0.82](https://reactnative.dev/docs/0.82/the-new-architecture/native-modules-custom-events) | Единственная декларация и ограниченный набор типов. Генератор Kiln даёт обычный Kotlin-интерфейс и вызов по ссылке из точки сборки приложения. |
| Expo Modules API, SDK 54 | Kotlin/Swift DSL `Name`, `AsyncFunction`, `Events`; на Android suspend-тело может жить в scope модуля. JS получает Promise. [DSL в SDK 54](https://github.com/expo/expo/blob/sdk-54/docs/pages/modules/module-api.mdx), [справочник](https://docs.expo.dev/modules/module-api/) | Явно различать срок жизни модуля и вызывающего запроса. Интерфейс порта описывает оба. |
| Capacitor 7 | TS interface и `registerPlugin<T>`, Android `@CapacitorPlugin`/`@PluginMethod`, отдельный web-плагин. Типизация объекта вызова и регистрация Android — два артефакта, разработчик сводит соответствие. [Android 7](https://capacitorjs.com/docs/v7/android/custom-code), [Web Plugin 7](https://capacitorjs.com/docs/v7/plugins/web) | Разные провайдеры одного интерфейса. Проверка регистрации при сборке, runtime capability только при фактической вариативности окружения. |
| NativeScript 8.8; nsh v0.10.0 (`138a434`) | NativeScript экспортирует доступ к нативным APIs через сгенерированные метаданные и допускает локальные Kotlin-классы. У nsh отдельный host API, `nativeModule` для зарегистрированных функций; TSX выполняется в JS-рантайме. Это разные проекты. [NativeScript 8.8+](https://docs.nativescript.org/guide/adding-native-code), [metadata](https://docs.nativescript.org/guide/metadata), [nsh modules](https://nsh.dev/modules/), [релиз nsh](https://github.com/longbridge/nsh/releases/tag/v0.10.0) | Именованные возможности вместо доступа к произвольным API Android из общего кода. |
| Lynx 4.3 | Android `LynxModule` с `@LynxMethod`, регистрация у хоста, вызов из JS, в примере LocalStorage результат через callback. [Native Modules 4.3](https://lynxjs.org/guide/use-native-modules.html) | Адаптеры живут у приложения, контракт событий и ошибок задаётся отдельно. |
| Redwood (`5c49a0b`) / Zipline 1.28.0 | Код UI — Kotlin, Treehouse генерирует API из схемы и использует контракт с хостом. Zipline передаёт обычные значения через kotlinx.serialization, сервисы по ссылке с `close()`, поддерживает suspend и Flow поверх QuickJS/Kotlin/JS. [Treehouse](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/redwood-treehouse/src/commonMain/kotlin/app/cash/redwood/treehouse/ZiplineTreehouseUi.kt), [релиз Zipline 1.28.0](https://github.com/cashapp/zipline/releases/tag/1.28.0), [сервисы Zipline](https://github.com/cashapp/zipline#interface-bridging) | Отделить DTO, подписки и владение ресурсом. Kotlin-эмиттер вызывает интерфейс напрямую и может передавать значения в памяти. |
| Kotlin Multiplatform, пример Gradle Kotlin 2.4.21 в Plasma | `expect/actual` проверяет наличие реализации общего объявления для цели. Обычные interfaces и внедрение дают подмену в тесте и выбор реализации на одной цели. [JetBrains, expected/actual](https://kotlinlang.org/docs/multiplatform/multiplatform-expect-actual.html) | Проверка наличия адаптеров похожа на `expect/actual`; TS является общим исходником, приложения внедряют разные реализации, включая embedded и TorrServer внутри Android. |
| TanStack Query v5, Solid Router `createAsync`, Solid 2.0.6 | Query привязывает состояние к ключу, умеет stale, gc, инвалидацию и отмену через AbortSignal при его потреблении. Router `createAsync` оборачивает `createResource` и читает Promise, отдельная `query` даёт переиспользование. В Solid 2 async `createMemo` участвует в реактивном графе, `<Loading>` и `<Errored>` обрабатывают ожидание и ошибку чтения. `createStore`/ `createProjection` решают реактивное хранение и reconciliation. [TanStack cancellation](https://tanstack.com/query/v5/docs/framework/solid/guides/query-cancellation), [invalidation](https://tanstack.com/query/v5/docs/framework/solid/guides/query-invalidation), [Router createAsync](https://docs.solidjs.com/solid-router/reference/data-apis/create-async), [Solid 2.0](https://www.solidjs.com/blog/solid-2-0-rc-the-big-reveal/), [локальная проба Solid 2](syntax-2026-12.md#локальная-проба) | Async memo годится для реактивного чтения, а TTL, dedup, мутации, физическая отмена и политика профиля требуют явного договора. Библиотеку TanStack в первый срез не закладывать: отдельный backend для Android всё равно придётся построить. |
| Mitosis (`e320f86`), ts2kt/Dukat | Mitosis поднимает дерево компонентов в IR, JS-выражения частично хранятся строками; цели Kotlin в проверенном генераторе нет. Dukat и архивный ts2kt переводят `.d.ts` в Kotlin external declarations для JS interop. [Mitosis](https://github.com/BuilderIO/mitosis/tree/e320f861f34426268c3812d343e4692ed1397ab4), [Dukat](https://github.com/Kotlin/dukat), [ts2kt](https://github.com/Kotlin/ts2kt) | Переиспользовать идею целевого IR. Объявления типов и компиляция тел функций требуют разных проходов. |
| DCloud uni-app x / UTS (HBuilderX 4.25+ для смешанного кода); Tynx 1.0.0 | UTS документирует компиляцию своего TS-подобного диалекта в Kotlin и JS, доступ к локальному Kotlin, ограничения на unions и платформенные ветки. Tynx публикует примеры генерации Kotlin/JVM из TS и заявляет typed IR на Oxc, Kotlin data classes, maps и sealed types. Компиляторы в исследовании не запускались; применимость к tsrs, Android и полнота async/отмены Tynx не проверены. [UTS](https://en.uniapp.dcloud.io/tutorial/syntax-uts.html), [порог HBuilderX](https://github.com/dcloudio/uni-app/blob/uni-app-x/docs/plugin/uts-plugin.md), [нативная интеграция](https://uniapp.dcloud.net.cn/uni-app-x/plugin/uts-plugin-hybrid.html), [Tynx 1.0.0](https://tynx.dev/) | Прямое понижение ограниченного языка имеет прецедент. Готовый backend под требования Kiln по этим источникам не подтверждён. |

## 3. Переносимый TS для логики

Предложение — расширить существующий frontend на tsrs/Oxc общими проверками и типизированным IR логики. Прикладные `.ts` и выражения `.tsx` используют один разрешённый набор. Frontend решает разрешение импортов, тип каждого выражения и выбранную операцию, проверки диалекта превращают подтверждённые AST и типы в IR. IR хранит типы, дискриминанты, эффекты вызова, области жизни и ссылки на позиции TS; Kotlin- и веб-эмиттеры принимают одни правила. Для веба сохраняются допустимые JS-выражения, вызываются общие по контракту функции runtime и Solid 2.0. В Android suspend-функции компилирует Kotlin, общие примитивы реализуются тонкой библиотекой на Kotlin и JS.

В [пробе tsrs/Oxc](kiln-practice-2026-12.md#проверка-tsrsoxc) проверены базовые TSX, типы и диагностика на ограниченном примере. Дополнительная проба для слоя данных проверила импорт с алиасом из другого файла, `await` над `Promise<Result<Page<Card>>>`, сужение по `kind` и тип результата `map`. Через API checker доступны `Page<Card>` и `string` для веток одного union. Нужно проверить разрешение перегрузок, переданный тип контекста, аннотации контрактов и устойчивость диагностики на неподдержанном коде. Пробел в данных checker — минимальный воспроизводимый пример и решение по контракту с владельцем. Бэкенд не должен выводить семантику из строк TS.

| Конструкция | Kotlin | Веб | Ограничение и риск |
| --- | --- | --- | --- |
| Декларации, условия, циклы | `val`/`var`, `if`/`when`, цикл по плотному списку | `const`/`let`, те же ветки и порядок | Поддержать ясный порядок вычисления и short-circuit. Условия только boolean, без JS truthiness/coercion, `var`, `==`, fallthrough и динамического вызова. |
| `async`/`await` | `suspend fun`, цепочка вызовов в `CoroutineScope` владельца; async-операции main-safe | `async/await`, `AbortController` на дерево задач | Первым шагом только непосредственный `await` известных операций, `parallelLimit` как явная операция со структурированной отменой, без сохраняемых/eager Promise, thenables, произвольных микрозадач или top-level await. Общее правило очереди событий и коммита снимков, поскольку даже исполненный Promise уступает microtask, а suspend может завершиться сразу. |
| Отмена и срок жизни | Родительский `Job`, suspend bridge отменяет внешнюю операцию, `finally` и закрытие ресурсов | AbortSignal подаётся в IO и подписки, при завершении scope вызывается abort/dispose | Обе отмены кооперативные. После `await` проверять владеющую попытку перед публикацией и перед очисткой в `finally`. Уже совершённую запись сообщает доменный результат/наблюдение. Транспортный abort и отбрасывание устаревшего результата проверять отдельно. [Отмена Kotlin](https://kotlinlang.org/docs/cancellation-and-timeouts.html), [Fetch](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch#canceling_a_request) |
| Ошибки | `Result<T, E>` как собственный sealed sum, для непредвиденных сбоев ограниченный `try/catch/finally`; проброс `CancellationException` | Tagged objects для ожидаемых ошибок, нормализация сбоя на границе JS | Поддержать `try/catch/finally`, в `catch` обрабатывать известную категорию через runtime. Остальные сбои пробрасываются в границу ошибок. Запрет `throw` строк, обработки отмены как failure и `return` из `finally`. Нормальная пустая страница — success, отличимый от failure. |
| Списки и map/filter/reduce/sort/find | `List<T>`, `map/filter/fold(initial)`, `sortedWith`, `firstOrNull`; индексы с заданной проверкой | Плотные readonly arrays, `map/filter/reduce(initial)`, копия + стабильная `sort`, `find` с нормализацией отсутствия | Поддержать callback фиксированных сигнатур. Без дыр, мутации входного массива, find по nullable-элементам без явного результата, implicit `sort` и `reduce` без seed. При равных ключах сохранять порядок, comparator чистый и суммарный. |
| Map/Set и равенство | `LinkedHashMap`/`LinkedHashSet`; структурное сравнение только в именованном API | `Map`/`Set` с сохранением порядка; JS штатно сравнивает ключи объектов по identity | Первым шагом string/ID ключи, локальная мутация при построении, readonly на выходе. Нет равенства объектов через `===`, строковые ключи не зависят от NaN/-0. Канонические ключи запросов строятся из фиксированного типизированного кортежа. |
| Строки | `String`, шаблоны, известные операции UTF-16, форматирование через i18n | `String`, шаблоны, те же контракты UTF-16 | Поддержать интерполяцию простых значений; порядок, casing, trim, regex и locale-sensitive сортировка требуют согласованных правил. Текст пользователя через i18n/адаптер, длина для проверки домена по явной единице. |
| `number`, индексы, большие ID | Общий конечный `Double`, проверяемые `Int32` для индексов/страниц, точные 64-битные идентификаторы и счётчики строкой через границу | JS `number`, range/finite checks для `Int32`, строки для точных больших значений | Целый литерал сам по себе не делает числовое выражение Kotlin Int. Обычное деление — Double; преобразование к Int явное и проверяемое, overflow не оборачивается. В первом профиле операции с возможным выходом в NaN/Infinity требуют явного безопасного варианта или диагностики на runtime-границе. Для точной арифметики счётчиков нужен отдельный API. |
| Время | `Clock` адаптера, epoch milliseconds в проверенном safe integer диапазоне, монотонные часы для in-memory TTL; форматирование через адаптер | Внедрённые wall и monotonic clocks, форматирование по локали | Запрет произвольного `Date.parse` в общем коде. Сохранённый возраст вычислять с учётом отката часов и версии формата; для кейсов календаря только явные UTC/zone/locale. |
| JSON и DTO | `JsonElement` и декодер со схемой до создания Kotlin DTO, можно использовать kotlinx.serialization | `JSON.parse` → `unknown` → тот же сгенерированный валидатор перед возвратом DTO | Генерация из ограниченной схемы. Тип TS сам не валидирует. Проверить required/null, discriminator, bounds, extra fields, ID и лимиты; режим неизвестных полей задаёт схема. Внешний payload и исключение с payload исключаются из пользовательских ошибок. |
| Объекты и классы | Именованные readonly records → data class/DTO; функции рядом | Plain objects и функции, без прототипов как части модели | Поддержать простые record literals, ограниченный copy/spread известных полей при одинаковой форме. Запрет классов/наследования, getter/setter, `this`, динамических ключей, `Proxy`, мутации DTO и runtime reflection. |
| Замыкания | Лямбды, захват immutable значений и типизированных ссылок | Стрелочные функции с тем же лексическим захватом | Поддержать захват snapshot параметров запроса. Захват изменяемых локальных переменных через границу времени и thread-sharing исключить. UI state меняется только владельцем в очереди событий. |
| Generics | Типизированные `Page<T>`, `Result<T,E>`, `List<T>`, helper-функции и Kotlin type parameters | Стереть типы после проверки tsrs | Поддержать простые generic-типы и функции с явной подстановкой в IR. Начать с fixed arity; без conditional/mapped types в диалекте, reflection по `T`, higher-kinded и открытой структурной совместимости. Codecs требуют явного runtime-дескриптора. |
| Union | Закрытые tagged branches → `sealed interface` + data class с exhaustive `when` | Объекты с литеральным `kind` и исчерпывающий `switch` | Поддержать литеральные enums и discriminated unions, сужение по тегу и проверку исчерпывания. Нет произвольных untagged unions, пересечений и overlapping shapes. |
| `null`/`undefined` | `T?`, `?.` и `?:` только при гарантированных типах | `null`, `?.`/`??`, нормализация отсутствия на границе | В DTO поле присутствует, для отсутствия допустим `null`. No unchecked `!`/`as`. При слиянии «не менять» и «очистить» различаются tagged patch (keep/clear/set). Эмиттер нормализует `undefined` от встроенных API. |
| Модули и импорты | Разрешённые статические импорты → Kotlin packages, квалифицированные имена и инъекция портов | Статические ES modules, side-effect free model imports, platform binding в entrypoint | Поддержать именованные и type-only импорты, проверять циклы значений и side effects при инициализации. TS-пакеты с произвольным JS, dynamic import, экзотические ambient types и Node/DOM API запрещены в общем слое. Веб-реализации пользуются DOM и Fetch в своём модуле. |

Стоимость сопоставима со вторым компилятором внутри Kiln: исходный frontend общий, но появляется полноценный pass типов/эффектов, lowering выражений и функций, рантаймы жизненного цикла, декодеры, проверка совместимости контрактов и сценарии паритета. Оценка трудозатрат до измерения скорости команды, в человеко-неделях разработки и ревью:

| Работа | Порядок объёма |
| --- | ---: |
| Проба tsrs, типизированный IR, правила диалекта, диагностика | 2–4 |
| Два эмиттера логики, source maps, golden и тесты семантики | 3–5 |
| Скоупы задач, отмена, общий API DTO и runtime-тесты | 3–5 |
| Codegen портов, контракты Home на обеих целях, сверка с ручным Plasma | 4–8 |
| **Итого первый доказанный Home** | **12–22** |

Оценка предполагает готовый каркас сборки, проверенный доступ checker к типам и существующие Android-клиенты. Не включает перенос всей кодовой базы, рендереры, публикацию и разработку веб-серверной инфраструктуры. Открытие произвольного JS/TS, классов, full Fetch и promise semantics существенно расширит матрицу; срок для полного переноса UI уточняется после Home, поиска и карточки.

## 4. Контракт платформенного модуля

Предложение — именованные `interface` в отдельном `.native.ts` с аннотацией ID и major/minor. Альтернативы: ambient `declare module "@plasma/native/..."` с отдельным манифестом (выглядит как обычный импорт, меньше видимости сборочного связывания), отдельная IDL (проще строго проверить формат при расширении на другие языки, дороже для автора TS). В первом варианте аннотации являются входом codegen, типы разрешаются через tsrs, сигнатуры сверяются со своим профилем ABI. Сборка пишет каноническое описание контракта и артефакты для двух целей; после смены ABI manifest проверяется в CI сравнением с базой.

```ts
import type { Int32, SafeInt, Snapshot, Result } from "@kiln/platform";

type ProfileRef = { id: string; revision: string };
type TorrentRef = { id: string };
type StreamRef = { id: string };
type FileInfo = { id: Int32; name: string; bytesDecimal: string };
type TorrentStats = { state: "buffering" | "working" | "closed"; bytesPerSecond: number | null };
type TorrentError = { kind: "offline" } | { kind: "metadataTimeout" }
  | { kind: "unknownFile" } | { kind: "closed" } | { kind: "unsupported" };

// @kilnNative plasma.torrents 1.0
export interface Torrents {
  open(locator: string): Promise<Result<TorrentRef, TorrentError>>;
  files(torrent: TorrentRef): Promise<Result<readonly FileInfo[], TorrentError>>;
  prepare(torrent: TorrentRef, fileId: Int32): Promise<Result<StreamRef, TorrentError>>;
  stats(torrent: TorrentRef): Snapshot<Result<TorrentStats, TorrentError>>;
  releaseStream(torrent: TorrentRef, stream: StreamRef): Promise<void>;
  close(torrent: TorrentRef): Promise<void>;
}

type HistoryRow = { mediaId: string; resumeMs: SafeInt; updatedAtMs: SafeInt };
type HistoryError = { kind: "profileChanged" } | { kind: "storage" };
type HistoryChange = { profile: ProfileRef; mediaId: string; watched: boolean; operationId: string };

// @kilnNative plasma.history 1.0
export interface History {
  recent(profile: ProfileRef, limit: Int32): Snapshot<Result<readonly HistoryRow[], HistoryError>>;
  markWatched(change: HistoryChange): Promise<Result<void, HistoryError>>;
}
```

`TorrentRef` и `StreamRef` объявляются в ABI как непрозрачные идентификаторы с разными типами, действующие у выдавшего экземпляра адаптера. В полном контракте для `open` будет tagged locator с разрешёнными вариантами, в примере одна строка для краткости. Android-обвязка сопоставляет операции с `TorrentEngine.open`, `TorrentSession.awaitMetadata/prepare/stats/releaseStream/close`; UI получает handle, а URI и заголовки остаются в паре `torrents`–`player`. Опрос статистики можно объединять на активную сессию; остановка наблюдения останавливает опрос. Подготовленный поток после handoff принадлежит плееру, lifecycle экрана снимает свои подписки и закрывает непринятые ресурсы. Веб при наличии поддерживаемого backend реализует те же операции, иначе сборка требует явный адаптер отсутствующей возможности. Методы освобождения идемпотентны, аварии очистки после передачи handle отчитываются хостом, завершение очистки требует отдельного ограниченного scope. Отмена между выделением handle и handoff обязана освобождать handle в адаптере.

Адаптер истории строится поверх Room/`WatchHistory`. Нужны методы с явно захваченным `ProfileRef`: существующие публичные методы части репозитория берут активный `CurrentProfile`, поэтому чтение или запись нельзя просто отложить между проверкой профиля и вызовом. Проверка ревизии и выбор области записи должны быть одной согласованной операцией с транзакцией/переключением профиля. Retry после неопределённого исхода использует тот же `operationId` и не может повторно поставить отметку с новой логической меткой. Для записи плеера отдельный API привязывает её к уже открытой сессии и сохранённому профилю. Веб-адаптер выбирает такую же семантику наблюдения и записи поверх backend или IndexedDB (см. Q4).

Набросок генерации (имена DTO сокращены, Kotlin `Outcome` соответствует tagged `Result`):

```kotlin
interface HistoryV1 {
    fun recent(profile: ProfileRef, limit: Int): Flow<Outcome<List<HistoryRow>, HistoryError>>
    suspend fun markWatched(change: HistoryChange): Outcome<Unit, HistoryError>
}

interface TorrentsV1 {
    suspend fun open(locator: String): Outcome<TorrentRef, TorrentError>
    suspend fun files(torrent: TorrentRef): Outcome<List<FileInfo>, TorrentError>
    suspend fun prepare(torrent: TorrentRef, fileId: Int): Outcome<StreamRef, TorrentError>
    fun stats(torrent: TorrentRef): Flow<Outcome<TorrentStats, TorrentError>>
    suspend fun releaseStream(torrent: TorrentRef, stream: StreamRef)
    suspend fun close(torrent: TorrentRef)
}
```

На Android generated binding получает реализации через конструктор точки композиции приложения. `suspend` наследует контекст запроса, а Flow collect запускается и закрывается в scope потребителя. Веб-генератор создаёт TS-тип для адаптера хоста (`HostContext` содержит `AbortSignal` и возможности цели) и JS binding, возвращающий `History`/ `Torrents` для выбранного scope. Пример одного метода веб-выхода:

```ts
export interface HistoryHostV1 {
  recent(ctx: HostContext, profile: ProfileRef, limit: Int32):
    AsyncIterable<Result<readonly HistoryRow[], HistoryError>>;
  markWatched(ctx: HostContext, change: HistoryChange):
    Promise<Result<void, HistoryError>>;
}

export function bindHistory(host: HistoryHostV1, scope: Scope): History {
  return {
    recent: (profile, limit) => scope.snapshot(ctx => host.recent(ctx, profile, limit)),
    markWatched: change => scope.call(ctx => host.markWatched(ctx, change)),
  };
}
```

У ABI допускаются примитивы с ограничениями чисел, строки, readonly lists, именованные records, tagged sums, nullable, opaque handles и заранее известные формы `Result`/ `Snapshot`. Платформенные объекты, callbacks произвольного типа, exceptions/stack traces, функции в DTO и `any` остаются за границей. Ожидаемые ошибки несут код и безопасные типизированные поля, UI подставляет перевод; внутренняя ошибка записывается с безопасным correlation ID. Логи не содержат тела, credentials или адресов из конфигурации пользователя.

`Snapshot<T>` — подписка scoped с начальным состоянием loading, затем первая текущая выборка и изменения. Возможна conflation последних значений при медленном потребителе; order внутри подписки сохраняется, unsubscribe прерывает источник, callbacks из закрытой подписки игнорируются. UI получает Solid accessor; Kotlin Flow и JS AsyncIterable остаются формой транспорта. Для уведомлений без потерь нужен отдельный контракт `EventStream` с порядком, backpressure и политикой переполнения/возобновления. История использует снимок, статистика движка допускает пропуски промежуточных значений. Async conversions не должны скрывать ошибку после первого значения или смешивать несколько поколений активного профиля.

Для Android и статической веб-сборки missing required port — ошибка при сборке. Реальная необязательность (например, поддержка локального движка) явно указана в реестре возможностей и отражается в UI. Версия имеет стабильный ID, несовместимые изменения — новый major, minor только добавления с явными defaults/опциональной capability. Смена nullable, единиц, ошибок, отмены, порядка, профиля по умолчанию и владения ресурсом проверяется как изменение поведения. Для удалённой реализации отдельно проверяется поддерживаемая версия wire-протокола. ABI-тест сравнивает канонические схемы, а сценарный контракт гоняется на реализации обеих целей.

## 5. Варианты слоя данных на главной

Во всех вариантах `HomeContext` — единый immutable снимок `{ profile, language, catalogRevision }`. В ревизии только непрозрачный идентификатор настройки провайдера, ключи и токены в кеш-ключ не попадают. Generation относится к жизни экземпляра главной: A → B → A создаёт разные попытки, даже если контекст A совпадает. При смене контекста UI в одном коммите очищает профильные ряды и начинает новую работу. Каждый опубликованный результат принадлежит владельцу текущей операции. Открытие страницы, догрузка, явный retry, завершение прошлого запроса и новое наблюдение сериализуются через очередь владельца. Нативный профиль/плеер также согласуют сохранение прогресса и сброс back stack. Следующие фрагменты — эскизы, имена `owner`, `queries` и `openHomeScope` описывают предложенные операции, они не входят в Solid.

### A. Явный TS-контроллер и кеш запросов

```ts
let home: HomeScope | null = null;

function enterHome(context: HomeContext): void {
  const previous = home;
  const scope = openHomeScope(context);
  home = scope;
  scope.replaceView(emptyHome(context));
  if (previous !== null) previous.dispose();
  scope.observe(history.recent(context.profile, 20), foldHistory);
  scope.observe(recommendations.rows(context.profile), foldRecommendations);
  requestSections(scope);
}

function requestSections(scope: HomeScope): void {
  scope.start("sections", async task => {
    const result = await task.ports.catalog.sections(scope.context);
    if (!task.isCurrent()) return;
    scope.applySections(result);
    if (result.kind === "ok") scope.approachFirstRows();
  });
}

function requestPage(row: RowId, intent: "nearEnd" | "retry"): void {
  const scope = home;
  if (scope === null) return;
  const page = scope.requestedPage(row, intent);
  if (page === null) return;
  const key = catalogPageKey(scope.context, row, page);
  scope.startRow(row, page, async task => {
    const result = await queries.load(key, task, intent, async flight => {
      return await flight.ports.catalog.page(scope.context, row, page);
    });
    if (!task.isCurrent()) return;
    scope.applyPage(row, page, result);
  });
}
```

`scope` владеет наблюдениями и сохранёнными intent, `startRow` single-flight на ряд и страницу, `requestedPage` возвращает сохранённый курсор неудачного запроса для retry (без увеличения номера), игнорирует дублирующий сигнал конца и последнюю страницу. При ошибке первой страницы показывается состояние ряда, при ошибке хвоста старые карточки и плитка повтора остаются. Свежий ответ без новых ID завершает ряд, если сервер игнорирует номер страницы. Stale-ответ после сетевого сбоя сохраняет возможность retry. `approachFirstRows` и события приближения используют очередь с ограничением конкурентности, сохраняют отложенное обновление ряда до ухода фокуса. `start`/`startRow` привязывают/отменяют transport (подстановка scope у вызова порта); очистка busy при завершении сверяет ID операции. `retrySections` повторяет `sections` в том же контексте с новой попыткой. `leaveHome` удаляет владельца до отмены и освобождает подписки.

По умолчанию кеш включает profile/revision, язык, каталог, операцию и аргументы. Для общей первой страницы каталога допустим отдельный ключ без профиля, если доказано, что данные, локаль и provider configuration совпадают. Кеш памяти владельца ограничен по размеру; общий запрос получает собственный scope и отменяется после ухода последнего потребителя. Только текущая попытка по ключу может записать результат. Поздний результат после инвалидации не обновляет кеш. `retry` делает fetch при сохранённой stale странице, ни одна из ошибок не маскируется пустым списком. Провайдер старого кеша возвращает значение с возрастом и схемой. Проекция stale/ready/failure остаётся независимой от persistence. Плюс — ход каждого запроса виден и переносим; цена — требуется небольшой runtime запросов и счётчики active owners.

### B. Декларативные async memo и keyed query

```ts
function HomeData(props: { context: HomeContext }) {
  return (
    <For each={[props.context]}>
      {context => <HomeScopeView context={context} />}
    </For>
  );
}

function HomeScopeView(props: { context: HomeContext }) {
  const context = props.context;
  const sections = createMemo(() => catalogSectionsQuery(context).read());
  const watchRows = useHistory(context.profile);
  return (
    <HomeFrame watchRows={watchRows()}>
      <Loading fallback={<HomePending />}>
        <Errored fallback={(_error, reset) =>
          <Retry run={() => { invalidateSections(context); reset(); }} />
        }>
          <For each={sections()}>
            {section => <AsyncRow context={context} section={section} />}
          </For>
        </Errored>
      </Loading>
    </HomeFrame>
  );
}

function AsyncRow(props: RowProps) {
  const page = createPagedQuery(props.context, props.section.id);
  const cards = createMemo(() => page.read());
  return <CardRail cards={cards()} onNearEnd={page.next} onRetryTail={page.retry} />;
}
```

Здесь `props.context` — стабильная ссылка до смены любого поля. `<For>` с одним элементом иллюстрирует keyed lifetime, точный API для Compose/DOM требует проверки. `createPagedQuery` держит список уже подтверждённых страниц, ошибки первой страницы выводит отдельной границей на ряд (опущена в фрагменте), retry хвоста управляет явным состоянием; повтор запроса секций инвалидирует query и сбрасывает error boundary. Scope disposal отменяет сигналы адаптера, сравнение идентичности защищает от late responses. Ограниченная очередь запросов всё равно нужна: render создаёт наблюдение, `approach` разрешает сетевое действие. Плюс — чтение асинхронных значений близко к Solid. Главная цена — в Compose потребуется воспроизвести ожидание/ошибки, пересчёт, reconciliation и события под фокусом. Один async memo не управляет TTL, объединением страниц и сроком жизни фоновой попытки. Выбирать после паритета A на сценах частичной готовности, смены профиля и фокуса.

### C. Событийная модель с чистым обновлением состояния

```ts
function dispatch(event: HomeEvent): void {
  const state = owner.current();
  const step = homeUpdate(state, event);
  owner.commit(step.state);
  owner.run(step.commands, dispatch);
}

// homeUpdate применяет схему:
// ContextChanged → новый epoch, reset, CancelOld, Sections и WatchHistory
// SectionsLoaded → принять только свой epoch/attempt, LoadInitialRows
// NearEnd → взять следующий курсор свободного ряда, LoadPage
// PageFailed → сохранить курсор, TailFailed
// RetryRow → новая попытка того же курсора, LoadPage
// PageLoaded → проверить epoch/attempt, объединить карточки по ID
```

Весь порядок одинаков в Kotlin и JS, удобно проигрывать трассы. `owner.run` исполняет команды параллельно в пределах бюджета, ответы возвращаются типизированными событиями; состояние неизменяемое и одно на экран. Это альтернатива для сложного workflow, где трасса важнее компактности. На Home добавляет типы команд и тройные переходы для каждого pager, подписки и повтора. Чистую проекцию `applyPage` и проверки поколений из этого варианта стоит использовать в A.

Предложение — A, адаптеры существующего каталога/истории и небольшая библиотека request state с Solid signals. Пусть Home владеет политикой, а библиотека даёт scoped run, keyed cache и повторяемый trace. Чистые вычисления применять в memo. Решение о синтаксисе async-чтения B принимать после первых сопоставимых Kotlin/JS результатов. Вариант C сохраняется для подсценариев с высокой ценой ошибки перехода, например первичный выбор синхронизации.

## 6. Приёмка первого среза

1. **Компилятор.** Один входной пакет `.ts + .tsx + .native.ts`, check tsrs, goldens Kotlin/JS/ABI и source maps. Позитивные кейсы на типизацию Page/Result, JSON, narrowing и imports. Негативные — ambient package с JS, untagged union, unchecked cast и смешивание Promise. Диагностика на строке и столбце исходного TS.
2. **Дифференциальный прогон без устройств.** JVM и JS исполняют одинаковый Home с fake clock и управляемыми адаптерами. Сравниваем трассу «начала → отмены → изменения по рядам → ошибки → освобождения» после границ commit. Пробуем синхронно завершённый suspend и немедленно resolved Promise; результат и видимые коммиты должны совпасть.
3. **Пагинация и кеш.** Старт 4, граница 2 ряда, максимум 3 запросов, повтор одного курсора, пустой успех, HTTP error, частичные ряды и последняя страница. Проверка порога догрузки и поведения ряда с фокусом, старых сохранённых страниц, границ 1 ч/7 суток, испорченного формата, потери сети и срока жизни stale. При дедупе двух потребителей отмена одного сохраняет общий запрос. Проверить блокировку перезаписи после invalidate.
4. **Гонки.** A → B → A и смена только языка при активных запросах секции, первой и следующей страниц, history и recommendations. Fake transport игнорирует abort и отдаёт старый ответ/ошибку после нового; старый `finally` не снимает занятость нового. Случаи ухода со страницы, перезапуска в том же контексте и закрытия профиля, ошибочная доставка callback после unsubscribe. Мутации для этих инвариантов должны ронять соответствующие тесты.
5. **Контракты адаптеров.** Kotlin Room fixture с миграцией и атомарной записью при гонке переключения, повтор `operationId`, cancellation/commit edge; поток событий sync после завершения экранного scope. Для движка — регистрация, отмена при передаче handle, release/close и продолжение уже переданного плееру потока. Для веба — CORS, разрешённые источники, отказ capability, отмена body, mapping браузерных ошибок. DTO-тесты с неверным типом, unknown discriminator, большой целой величиной и чувствительными строками в некорректном JSON.
6. **Паритет UI.** Сценарии ручного Plasma: ряды истории вставляются без сдвига существующего фокуса, stale снимок видим при refresh, хвост ошибки повторяется с той же позиции, новый профиль сбрасывает маршрут/фокус. Прогоны и замеры по [бюджетам архитектуры](../architecture.md#9-проверки-и-бюджеты), физические устройства только по отдельному разрешению.

### Проверки исследования

| Пункт задания | Свидетельство |
| --- | --- |
| Инвентарь и граница | §1, подсчёт по Git, проверка `AppContainer`, `CatalogFeed`, `WatchHistory`, Gradle и схемы данных. |
| Практика инструментов | §2, версии и ссылки на спецификации и исходники. |
| Профиль TS | §3, таблица семантики и проба tsrs ниже. |
| Контракты | §4, обе формы codegen и правила поведения адаптеров. |
| Сценарии главной | §5, три эскиза и проверки паритета выше. |

Проба на Node 24.15.0 и tsrs 7.1.0 (checker CLI 7.1.2) использует два TS-файла под `/tmp`, строгий режим, ESM и source maps. Инвентарь и проверка ссылок выполнены на Python 3.14.10.

| Команда | Exit | Время | Результат |
| --- | ---: | ---: | --- |
| `python3 /tmp/kiln-data-inventory.py` из Plasma | 0 | 0,46 с | Объёмы в §1 |
| `node checker.mjs` | 0 | 80 мс | Алиас, `await`, сужение и `map` |
| `./node_modules/.bin/tsrs` | 0 | 70 мс | Эмиссия JS |
| `test -s out/main.js.map` | 0 | <1 мс | Карта исходников создана |
| `node cases.mjs` | 0 | 20 мс | Успех, ошибка, пустая страница |
| `python3 /tmp/kiln-data-links.py docs/README.md docs/research/data-layer-2026-12.md` | 0 | 22 мс | 32 локальные ссылки с проверкой якорей |

Функциональность адаптеров, совместимость браузеров и перевод эскизов в Kotlin здесь не проверены. Нормативный текст архитектуры ведётся отдельной задачей.

## Открытые вопросы

1. **Q1. Какие порты принять на первом этапе?** Предложение — `catalog`, `history`, `recommendations`, `profiles` и узкий порт для кеша первой страницы Home. Движок, плеер, sync и OAuth оформить по тому же контракту, когда их потребуют экраны. Вся политика запроса и представления Home уже в TS.
2. **Q2. Какая политика кеша определяет приёмку Home?** Предложение — сохранить 1 час/7 суток и поведение под фокусом на существующих данных, управлять TTL и показом из Kiln, чтение старого формата оставить адаптеру. Общий порт `http` вводить с первым доказанным общим клиентом публичного JSON.
3. **Q3. Какой профиль языка согласовать до кода?** Предложение — scoped async/await, typed results, nullable records и закрытые tagged unions, чистые memo и вариант A. Утвердить после пробы checker и двух эмиттеров на Home trace; цену 12–22 человеко-недель сверить на спайке.
4. **Q4. Что умеет веб Plasma при первом переносе?** Предложение — отдельно согласовать доступ к каталогу и авторизованным данным, жизненный цикл веб-истории и серверный backend для стримов. Для каждой отсутствующей возможности определить состояние интерфейса до кода. CORS, LAN, протокол хранилища и возможности воспроизведения проверять на выбранных поколениях Tizen/webOS.
5. **Q5. Как фиксировать ABI и область профиля?** Предложение — TS-интерфейс с аннотацией версии, канонический manifest для проверки совместимости, закрытая `ProfileRef` с ревизией. Принять обязательный сценарий A → B → A и согласовать с Plasma транзакционное решение для адаптера истории.
