# Сверка макетов главной Plasma с каталогом CSS и контрактами фокуса Kiln

> **Цель:** сверить существующие HTML-макеты главной Plasma с каталогом CSS и контрактами фокуса Kiln до переноса экрана.
> **Статус:** на согласовании владельца
> **Обновлено:** 2026-12-22 · **Решения:** 2026-12-20, 2026-12-21
> **Связанные:** [архитектура](../architecture.md#12-план-работ), [решения](../decisions.md), [каталог CSS](../../spec/css/catalog.json), [диалект CSS](../../spec/css/dialect.json), [токены v2](../../spec/css/tokens-v2.json), [контракт фокуса](../../spec/focus/contract.md), [дизайн-система Plasma](../design/plasma-design-system.md#6-движение-и-фокус)

## Короткий итог

1. **Инвентарь форм-факторов:** для ТВ в Plasma есть **13 HTML-макетов главной** (4 базовых и 9 связанных состояний, масштаб `1920×1080 px = 960×540 dp`). Для **телефона** отдельного макета мобильной главной (`phone-home.html`) **нет** — все 13 файлов `phone-*.html` описывают веб-пульт на телефоне (ДС §8.16); для ориентира сверены ближайшие `phone-mine.html` и `phone-search.html`. Для **раскладушки и планшета** макетов **не найдено**. Явной отметки об утверждении конкретных HTML-файлов главной в репозитории Plasma **не найдено** (утверждены правила фокуса v2 от 2026-12-20, а не отдельные файлы).
2. **CSS ТВ-макетов главной:** извлечено скриптом [tools/mockup-css-inventory.py](../../tools/mockup-css-inventory.py) **5 446 деклараций** (46 уникальных свойств, 300 пар «свойство/значение»). Все UI-свойства ТВ-главной (5 204 декларации) **покрыты каталогом Kiln**; 34 вхождения `clip-path: polygon(…)` (пометка `expensive`) принадлежат только заглушкам artwork. `@keyframes`, `@media` и `var(--…)` в макетах не используются; из `<style>` вносят шум только обвязка `@font-face` и тег-селекторы `html`/`body`/`a`/`a:hover`.
3. **CSS телефонных ориентиров:** в `phone-search.html` найдены **отложенные** `display: grid` + `grid-template-columns` и **отклонённое** `hyphens: auto` (6×). В будущих мобильных макетах главной их нужно заменить на `flex` и стандартный перенос.
4. **Недостающие куски между ДС, каталогом и фокусом:** в каталоге CSS нет `mask-image` для левой маски ряда `MediaRow` (`DstIn`, ДС §7.3); в `tokens-v2.json` не хватает базовых цветов палитры (`--surface1`, `--surface2`, `--text-secondary`, `--text-tertiary`, `--warning` и др.); в `spec/focus/scenarios/` не покрыты 7 сценариев главной (обход многопунктового rail, `RowRetryTile` с переносом фокуса на новую карточку, скелеты в хвосте ряда, фокусируемый блок «Обновляем данные…», баннер оффлайна над рядами, стартовый экран скелета с `anchor`, отмена touch-нажатия при скролле). Также найдено расхождение по `Back` из раскрытого rail на Главной между ДС §7.1 и контрактом `spec/focus/contract.md` (см. Q4).

## 1. Инвентарь макетов главной Plasma

Источник: `plasma-tv:docs/design/design/screens/` (канонический список — `index.html`, проверено только чтением).

### 1.1 ТВ (`1920×1080 px = 960×540 dp`, масштаб ×2)

| Файл | Назначение | Коммит Plasma | Дата | Утверждение в Plasma |
| --- | --- | --- | --- | --- |
| `home.html` | Главная (базовое состояние, раскрытая 1-я карточка K2, свёрнутый rail) | `03515a76` | 2026-12-20 | не найдено (правила фокуса v2 утверждены 2026-12-20) |
| `home-menu-open.html` | Главная — раскрытый rail, фокус C1 на «Каталог» | `03515a76` | 2026-12-20 | не найдено |
| `home-row-loading-more.html` | Главная — догрузка хвоста ряда (фокус на 4-й карточке, 3 скелета) | `03515a76` | 2026-12-20 | не найдено |
| `home-row-more-error.html` | Главная — ошибка догрузки ряда (фокус на `RowRetryTile` «Повторить») | `03515a76` | 2026-12-20 | не найдено |
| `reco-home-row.html` | Главная — ряд «Рекомендуем вам» | `03515a76` | 2026-12-20 | не найдено |
| `reco-home-continue.html` | Главная — новая серия в «Продолжить просмотр» (бейдж «Новая серия») | `03515a76` | 2026-12-20 | не найдено |
| `state-home-loading.html` | Состояние — начальная загрузка главной (скелет hero и ряда) | `9d9e155e` | 2026-12-18 | не найдено (устарел: `top: 600px`, `gap: 24px` до ритма v2) |
| `state-home-offline.html` | Состояние — нет интернета (баннер + «Повторить» + «Продолжить» + пустой ряд) | `cea8d78a` | 2026-12-20 | не найдено |
| `sync-indicator-home.html` | Главная — спиннер в свёрнутом rail и блок «Обновляем данные…» | `03515a76` | 2026-12-20 | не найдено (в `11-decisions.md` 2026-12-16: «на согласование»; блок в макете не фокусируется, высота 260 px вместо 336 px по ДС §7.8) |
| `sync-indicator-menu-open.html` | Главная — раскрытый rail со строкой «Синхронизация…» | `03515a76` | 2026-12-20 | не найдено |
| `sync-indicator-done.html` | Главная — «Обновлено» (галочка в свёрнутом rail) | `03515a76` | 2026-12-20 | не найдено |
| `sync-indicator-failed.html` | Главная — «Нет связи с облаком» (`cloud_off` в свёрнутом rail) | `03515a76` | 2026-12-20 | не найдено |
| `profile-rail.html` | Главная — раскрытый rail со строкой «Сменить профиль» в фокусе C1 | `03515a76` | 2026-12-20 | не найдено |

Мелкое расхождение внутри ТВ-макетов: в `home.html`, `sync-indicator-home.html` и `sync-indicator-failed.html` круги иконок свёрнутого rail имеют `width: 80px; height: 80px` (40 dp, как в ДС §7.1), а в `home-row-loading-more.html`, `home-row-more-error.html`, `reco-home-*.html`, `state-home-*.html` и `sync-indicator-done.html` — `width: 72px; height: 72px` (36 dp). В `sync-indicator-home.html` и `sync-indicator-failed.html` подписи под малыми постерами отсутствуют (до решения v2 от 2026-12-20).

### 1.2 Телефон (`780×1688 px = 390×844 dp`, масштаб ×2)

Отдельного макета мобильной главной приложения Plasma (`phone-home.html`) **не найдено**. Все 13 файлов `phone-*.html` в `plasma-tv:docs/design/design/screens/` (`phone-pair`, `phone-search`, `phone-details`, `phone-releases`, `phone-source`, `phone-episodes`, `phone-now`, `phone-profile`, `phone-mine`, `phone-settings`, `phone-search-servers`, `phone-search-add`, `phone-settings-torrserver`) датированы `9d9e155e` (2026-12-18) и относятся к **веб-пульту на телефоне** (ДС §8.16). Для ориентира по CSS и touch-трассе проанализированы два ближайших по композиции файла:

| Файл (ориентир веб-пульта) | Что показывает | Коммит Plasma | Дата | Утверждение в Plasma |
| --- | --- | --- | --- | --- |
| `phone-mine.html` | «Моё»: шапка + горизонтальный ряд «Продолжить просмотр» + чипы + вертикальный список + нижняя панель | `9d9e155e` | 2026-12-18 | не найдено (веб-пульт, не мобильная главная) |
| `phone-search.html` | «Поиск»: шапка + строка поиска + чипы + 3-колоночная сетка постеров + нижняя панель | `9d9e155e` | 2026-12-18 | не найдено (веб-пульт, не мобильная главная) |

### 1.3 Раскладушка и планшет

**Не найдено** ни одного макета в `plasma-tv:docs/design/` (проверено по всему дереву `docs/`). Требуется создание и утверждение макетов в репозитории Plasma до переноса адаптивной главной в KILN-09 (см. Q1).

## 2. Инвентарь CSS-свойств и значений

Извлечение выполнено скриптом [tools/mockup-css-inventory.py](../../tools/mockup-css-inventory.py) (стандартная библиотека Python, без внешних зависимостей) с проверкой против [spec/css/catalog.json](../../spec/css/catalog.json), [spec/css/dialect.json](../../spec/css/dialect.json) и [spec/css/tokens-v2.json](../../spec/css/tokens-v2.json).

### 2.1 Сводка по конструкциям CSS

| Конструкция | ТВ-главная (13 файлов) | Телефон-ориентир (`phone-mine`, `phone-search`) | Статус в Kiln |
| --- | --- | --- | --- |
| Всего деклараций | 5 446 (5 238 UI + 208 `@font-face`) | 673 (641 UI + 32 `@font-face`) | — |
| Уникальных свойств | 46 (45 UI + `src`) | 41 (40 UI + `src`) | — |
| `var(--…)` | 0 (не используются; все цвета/размеры литеральные) | 0 | В Kiln экраны обязаны использовать `var(--…)` |
| `@keyframes` | 0 | 0 | Поддерживается Tier 2; понадобится для спиннера «Обновляем данные…» |
| `@media` | 0 | 0 | Поддерживается диалектом; понадобится для телефона/планшета |
| `@font-face` | 52× (`home.html:10–13` и др.) | 8× (`phone-mine.html:10–13`) | Требует согласования / обвязка макета (в Kiln шрифт Inter задаётся конфигом, `KCSS0007` в модулях) |
| Селекторы `<style>` | `body`, `html`, `a`, `a:hover` (`home.html:14–16`, по 13×) | `body`, `html`, `a`, `a:hover` (`phone-mine.html:14–16`, по 2×) | Обвязка макета (в CSS Modules Kiln допустимы только `.class[:state]`, `KCSS0004`) |
| Псевдоклассы | только `a:hover` (13×) | только `a:hover` (2×) | `:hover` в диалекте; `:focus-visible` в макетах выражен статическими inline-стилями |

### 2.2 Полная таблица свойств ТВ-макетов главной (13 файлов)

| Свойство | Кол-во | Примеры значений (`файл:строка`) | Статус в каталоге |
| --- | ---: | --- | --- |
| `-webkit-box-orient` | 60 | `vertical` (`home.html:26`) | есть (`vendorRules.line-clamp`) |
| `-webkit-line-clamp` | 60 | `2` (`home.html:30`), `3` (`home.html:26`) | есть (`vendorRules.line-clamp`) |
| `align-items` | 186 | `center` (`home.html:21`), `flex-start` (`home.html:30`), `baseline` (`state-home-offline.html:25`) | есть (Tier 1) |
| `align-self` | 4 | `flex-start` (`home-menu-open.html:21`) | есть (Tier 1) |
| `background` | 413 | `transparent` (`home.html:21`), `#0A0A0F` (`home.html:20`), `linear-gradient(90deg, …)` (`home.html:21`), многослойный `radial-gradient(…), linear-gradient(…)` (artwork-заглушки) | есть (Tier 1) |
| `border` | 3 | `2px dashed #2F2F3B` (`state-home-offline.html:28`), `2px solid #24242F` (`sync-indicator-home.html:53`), `none` (`state-home-offline.html:24`) | есть (Tier 1) |
| `border-radius` | 240 | `24px` (`home.html:30`), `40px` (`home.html:21`), `50%` (`profile-rail.html:21`), `60px 60px 0 0` (`home.html:21`) | есть (Tier 1) |
| `bottom` | 42 | `0` (`home.html:21`), `30px` (`home.html:30`) | есть (Tier 1) |
| `box-shadow` | 15 | `inset 0 0 0 4px #F4F3F8, inset 0 0 0 6px rgba(10,10,15,.55)` (`home.html:30`), `inset 0 0 0 4px #F4F3F8` (`home-menu-open.html:21`) | есть (Tier 1, K2/C1 inset) |
| `box-sizing` | 50 | `border-box` (`home.html:21`) | есть (Tier 1) |
| `clip-path` | 34 | `polygon(100% 0, 100% 100%, 0 100%)` (`home.html:21`), `polygon(30% 0,70% 0,…)` (`home.html:21`), `polygon(0 8%,100% 0,…)` (`reco-home-continue.html:21`) | есть, дорогое (`cost=expensive`, `KCSS0011`; **только заглушки artwork**, в реальном UI не используется) |
| `color` | 306 | `#F4F3F8` (`home.html:20`), `#B9B7C6` (`home.html:21`), `#CDBFF8` (`home.html:15`), `#FFFFFF` (`home-menu-open.html:21`) | есть (Tier 1) |
| `display` | 337 | `flex` (`home.html:21`), `inline-flex` (`home.html:25`), `-webkit-box` (`home.html:26`), `inline-block` (`profile-rail.html:21`) | есть (Tier 1 + `vendorRules`) |
| `flex` | 259 | `none` (`home.html:21`), `1` (`home.html:21`) | есть (Tier 1) |
| `flex-direction` | 103 | `column` (`home.html:21`) | есть (Tier 1) |
| `font` | 97 | `500 28px/36px Inter, sans-serif` (`home-menu-open.html:21`), `800 20px/24px Inter, sans-serif` (`home.html:25`), `700 25px/1 Inter, sans-serif` (`profile-rail.html:21`) | есть (Tier 1) |
| `font-family` | 83 | `Inter, system-ui, sans-serif` (`home.html:20`), `Inter, sans-serif` (`home.html:25`); `'Inter'` внутри `@font-face` (`home.html:10`, 52×) | есть в UI (Tier 1); `@font-face` — обвязка макета |
| `font-size` | 108 | `68px` (`home.html:22`), `36px` (`home.html:29`), `24px` (`home.html:30`) | есть (Tier 1) |
| `font-style` | 52 | `normal` (`home.html:10`, только внутри `@font-face`) | есть в каталоге (Tier 1), но здесь обвязка `@font-face` |
| `font-weight` | 142 | `600` (`home.html:29`), `700` (`home.html:22`); `400`–`700` в `@font-face` (`home.html:10–13`, 52×) | есть в UI (Tier 1); `@font-face` — обвязка |
| `gap` | 146 | `16px` (`home.html:21`), `24px` (`home.html:21`), `36px` (`home.html:30`) | есть (Tier 1) |
| `height` | 496 | `1080px` (`home.html:20`), `336px` (`home.html:30`), `100%` (`home.html:25`), `1px` (`home.html:21`) | есть (Tier 1) |
| `inset` | 92 | `0` (`home.html:21`) | есть (Tier 1) |
| `justify-content` | 95 | `center` (`home.html:21`) | есть (Tier 1) |
| `left` | 187 | `0` (`home.html:21`), `224px` (`home.html:21`), `50%` (`sync-indicator-home.html:28`) | есть (Tier 1) |
| `letter-spacing` | 27 | `-0.01em` (`home.html:22`), `.01em` (`home.html:25`) | есть (Tier 1) |
| `line-height` | 108 | `80px` (`home.html:22`), `48px` (`home.html:29`), `30px` (`home.html:30`) | есть (Tier 1) |
| `margin` | 55 | `0` (`home.html:14`), `0 0 32px` (`home.html:29`), `0 0 28px` (`state-home-offline.html:25`) | есть (Tier 1) |
| `margin-bottom` | 1 | `16px` (`profile-rail.html:21`) | есть (Tier 1) |
| `margin-left` | 3 | `40px` (`home-menu-open.html:21`) | есть (Tier 1) |
| `margin-top` | 3 | `-6px` (`state-home-offline.html:26`) | есть (Tier 1) |
| `overflow` | 225 | `hidden` (`home.html:20`) | есть (Tier 1) |
| `padding` | 72 | `56px 0` (`home.html:21`), `0 28px` (`home-menu-open.html:21`), `0 40px 0 32px` (`state-home-offline.html:24`) | есть (Tier 1) |
| `padding-left` | 4 | `40px` (`home-menu-open.html:21`), `28.1px` (`profile-rail.html:21`), `44px` (`state-home-offline.html:24`) | есть (Tier 1) |
| `padding-right` | 1 | `44px` (`state-home-offline.html:24`) | есть (Tier 1) |
| `padding-top` | 1 | `10px` (`state-home-offline.html:26`) | есть (Tier 1) |
| `pointer-events` | 12 | `none` (`home.html:30`) | есть (Tier 1) |
| `position` | 505 | `relative` (`home.html:20`), `absolute` (`home.html:21`) | есть (Tier 1) |
| `right` | 73 | `0` (`home.html:28`), `12px` (`home.html:30`), `96px` (`state-home-offline.html:22`) | есть (Tier 1) |
| `src` | 52 | `url('fonts/Inter-Regular.woff2') format('woff2')` (`home.html:10`, только внутри `@font-face`) | нет в каталоге (обвязка `@font-face`, не нужна в CSS Modules) |
| `text-align` | 1 | `center` (`home-row-more-error.html:23`) | есть (Tier 1) |
| `top` | 178 | `0` (`home.html:21`), `128px` (`home.html:21`), `492px` (`home.html:28`) | есть (Tier 1) |
| `transform` | 15 | `translateY(-8px) scale(1.025)` (`home.html:30`), `translateY(-8px) scale(1.04)` (`home-row-loading-more.html:23`), `translateX(-50%)` (`sync-indicator-home.html:28`) | есть (Tier 1) |
| `white-space` | 1 | `nowrap` (`sync-indicator-menu-open.html:22`) | есть (Tier 1) |
| `width` | 460 | `1920px` (`home.html:20`), `598px` (`home.html:30`), `224px` (`home.html:30`), `42%` (`home.html:30`), `auto` (`home-menu-open.html:21`) | есть (Tier 1) |
| `z-index` | 39 | `5` (`home.html:21`), `4` (`home.html:21`), `2` (`home.html:30`) | есть (Tier 1) |

### 2.3 Дополнительные свойства из телефонных ориентиров (`phone-mine.html`, `phone-search.html`)

Свойства, встретившиеся в `phone-mine.html` и `phone-search.html` сверх таблицы ТВ-главной:

| Свойство | Кол-во | Значения (`файл:строка`) | Статус в каталоге |
| --- | ---: | --- | --- |
| `aspect-ratio` | 6 | `2/3` (`phone-search.html:25`) | есть (Tier 1) |
| `border-top` | 2 | `2px solid #24242F` (`phone-mine.html:28`) | есть (Tier 1) |
| `column-gap` | 1 | `24px` (`phone-search.html:24`) | есть (Tier 1) |
| `display: grid` | 1 | `grid` (`phone-search.html:24`) | **отложено** (решение 2026-12-21: использовать flex) |
| `grid-template-columns` | 1 | `repeat(3, minmax(0,1fr))` (`phone-search.html:24`) | **отложено** (решение 2026-12-21) |
| `hyphens` | 6 | `auto` (`phone-search.html:25`) | **отклонено** (решение 2026-12-21) |
| `min-width` | 6 | `0` (`phone-search.html:25`) | есть (Tier 1) |
| `row-gap` | 1 | `32px` (`phone-search.html:24`) | есть (Tier 1) |
| `text-overflow` | 2 | `ellipsis` (`phone-mine.html:21`) | есть (Tier 1) |

Примечание: для 13 всех файлов `phone-*.html` дополнительных неизвестных свойств также нет — те же `display: grid` (2×), `grid-template-columns` (2×), `hyphens: auto` (9×) и `clip-path` в artwork-заглушке `phone-details.html` (3×).

### 2.4 Цветовые токены UI в макетах главной vs `spec/css/tokens-v2.json`

В [spec/css/tokens-v2.json](../../spec/css/tokens-v2.json) сейчас описаны 15 цветов фокуса v2, но в макетах главной используются и другие цвета палитры P0:

| Цвет в макете | Пример (`файл:строка`) | В `tokens-v2.json` | Имя в ДС Plasma §3 |
| --- | --- | --- | --- |
| `#121219` | `state-home-offline.html:22`, `sync-indicator-home.html:53` | нет | `surface1` |
| `#1A1A23` | `home-row-loading-more.html:23`, `state-home-loading.html:22` | нет | `surface2` |
| `#B9B7C6` | `home.html:21`, `home.html:23` | нет | `textSecondary` |
| `#8A889C` | `state-home-offline.html:28`, `sync-indicator-failed.html:29` | нет | `textTertiary` |
| `#FFB547` | `state-home-offline.html:23` | нет | `warning` |
| `#F5C518` / `#000000` | `home.html:25` (бейдж IMDb) | нет | бренд IMDb (ДС §7.5) |
| `#01B4E4` / `#04121A` | `home.html:25` (бейдж TMDB) | нет | бренд TMDB (ДС §7.5) |
| `#FFFFFF1F`, `#FFFFFF40`, `#0A0A0F*` | `home.html:21,25,30`, `home-menu-open.html:21` | нет | scrim, трек прогресса, подложка бейджа |

### 2.5 Свойство из ДС Plasma, отсутствующее в макетах и каталоге

В ДС §6.1 п. 9 и §7.3 для `MediaRow` на ТВ задана **альфа-маска у левого края** (`x ≤ 72 dp → 0`, `72…100 dp → переход к 1`, `x ≥ 100 dp → 1`, в Compose `DstIn` в слое). В HTML-макетах она не нарисована, а в [spec/css/catalog.json](../../spec/css/catalog.json) свойства `mask-image` / `-webkit-mask-image` отсутствуют (см. §4 и Q2).

## 3. Трасса ввода и сопоставление с `spec/focus/`

Формат ID по [spec/focus/contract.md](../../spec/focus/contract.md): `<route>/<zone>/<key>/<control>`.

### 3.1 ТВ-трасса D-pad

Зоны экрана Главной (`route = home`):
- `rail` (`kind: rail`): `home/rail/home/button`, `home/rail/catalog/button`, `home/rail/search/button`, `home/rail/favorites/button`, `home/rail/history/button`, опционально `home/rail/profile/button` (`profile-rail.html`), `home/rail/settings/button`. Индикатор синхронизации (`role="status"`) не фокусируется.
- `offline_banner` (`state-home-offline.html`, условная зона над рядами): `home/offline_banner/retry/button`.
- Ряды контента (`kind: shelf`, режим `shelf-memory`): `continue_watching`, `recommended` (или `home/recommended/updating/placeholder` при «Догоняем»), `trending`, `now_playing`, `popular_movies`, `popular_series`, …, в каждом `home/<row>/<itemKey>/poster` и в хвосте ошибки `home/<row>/retry/button`.

| Макет / сценарий | Ввод | Ожидаемая цель фокуса и эффект | Покрытие в `spec/focus/scenarios/` |
| --- | --- | --- | --- |
| `home.html` — горизонтальный ряд | `Right` / `Left` | `home/popular_movies/odyssey/poster` ↔ `dune2/poster` ↔ …; на последней упор, на первой `Left` → `home/rail/home/button` (раскрытие rail) | **покрыто** (`rail-row.json`, `held-arrows.json`, `rtl-row.json`) |
| `home.html` — раскрытие постера 16:9 | пауза `posterDwell` (1500 мс) | Ширина `112 → 299 dp`, сдвиг соседей и hit-test, ID `home/popular_movies/odyssey/poster` и фокус сохраняются | **покрыто** (`poster-reflow.json`) |
| `home.html` — смена рядов | `Down` / `Up` | `home/popular_movies/<key>/poster` → `home/popular_series/<first>/poster`; повторный `Up` → запомненный `<key>` (`shelf-memory`, при удалении — зажим индекса) | **покрыто** (`shelf-memory.json`, `shelf-memory-clamp.json`) |
| `home.html` — переход в карточку и возврат | `Center/OK` → `Back` | Открытие деталей (`details/...`), `Back` восстанавливает запись `home`, ключ и scroll anchor | **покрыто** (`back-restore.json`) |
| `home.html` — `Back` на корне | `Back` (серия) | Не 1-я карточка → 1-я карточка первого ряда → `rail` → системный выход (`exited: true`) | **покрыто** (`root-back.json`) |
| `home-menu-open.html`, `sync-indicator-menu-open.html`, `profile-rail.html` | `Up` / `Down` в rail; `Right`; `Center/OK`; `Back` | `Up`/`Down` по 6–7 пунктам без зацикливания (индикатор «Синхронизация…» пропускается); `Right` → возврат на контентный якорь; `OK` → смена раздела или «Кто смотрит?»; **`Back` — расхождение ДС §7.1 (свернуть rail) vs `root-back.json` (системный выход на Главной)** | **частично** (`rail-row.json` только с 1 пунктом; нет обхода 6–7 пунктов и смены раздела) |
| `home-row-loading-more.html` — догрузка хвоста | `Right` на 4-й карточке; приход снимка | 3 скелета не фокусируются → `Right` упирается на `home/popular_movies/inception/poster`; при приходе новых карточек якорь сохранён, `Right` ведёт на 5-ю карточку; фоновая замена показанных ключей отложена до ухода из ряда | **частично** (`load-while-focused.json`, `loading-retains-focus.json`; нет проверки упора в нефокусируемые скелеты) |
| `home-row-more-error.html` — ошибка догрузки | `Right` → `Center/OK` → успех | `Right` с 4-й карточки → `home/popular_movies/retry/button`; `OK` запускает повтор (плитка на месте); после успеха фокус переходит на **первую новую карточку** (позиция плитки, ДС §7.3) | **не покрыто** |
| `reco-home-continue.html` — «Продолжить» | `Center/OK`, долгий `OK`, вставка ряда выше | Короткий `OK` → детали; долгий `OK` → контекстное меню (ДС §8.15); вставка нового ряда выше фокуса откладывается (`HomeRowHold`) | **частично** (`insert-above-focus.json`, `modal-scope.json`; нет сценария долгого `OK` на карточке главной) |
| `sync-indicator-home.html` — «Обновляем данные…» | `Up`/`Down` через ряд, `OK`, завершение «Догоняем» | По ДС §7.8 блок фокусируется (`home/recommended/updating/placeholder`), `OK` — no-op; после готовности рекомендаций фокус переходит на первую карточку ряда до удаления блока | **не покрыто** (плюс сам HTML-макет устарел относительно ДС §7.8) |
| `state-home-offline.html` — баннер оффлайна и пустой ряд | `Up` с «Продолжить» → `OK` на «Повторить»; `Down` | `Up` → `home/offline_banner/retry/button`; `Left` → `rail`; `Down` с «Продолжить» упирается (пустой ряд «Популярные фильмы» пропускается) | **не покрыто** |
| `state-home-loading.html` — стартовый скелет | вход → приход первого снимка | Пока нет живых карточек, системный фокус на служебном `anchor` (или `rail`), `OK` не срабатывает; при приходе снимка фокус встаёт на первую карточку | **не покрыто** (`anchor` описан в `contract.md`, сценария нет) |

### 3.2 Телефон — touch-трасса (ориентиры `phone-mine.html`, `phone-search.html`)

Сенсорный режим (`modality = touch`, `focusVisible = false`, кант фокуса не рисуется):
- **Тап по карточке / чипу / вкладке нижней панели / аватару профиля:** `touchDown` → `active` (затемнение 8 % по ДС §8.16) → `touchUp` → ровно одно действие, подавление синтезированного mouse click, D-pad якорь не пишется. **Покрыто** `phone-tap.json` и `modality.json`.
- **Горизонтальный свайп ряда «Продолжить просмотр» и вертикальная прокрутка ленты/сетки:** `touchDown` → захват скроллом → отмена `active` (press), инерция платформы, карточка не открывается. В `contract.md` правило есть, но **отдельного сценария в `spec/focus/scenarios/` нет**.
- **Системный жест `Back`:** закрытие шторки профиля (`phone-profile.html`, модальный scope) → возврат на предыдущий экран с восстановлением позиции прокрутки → выход с корня. **Частично покрыто** (`modal-scope.json`, `back-restore.json` — только в D-pad модальности).

## 4. Список пробелов и предложения для владельца

| # | Пробел | Категория | Где | Предложение |
| --- | --- | --- | --- | --- |
| 1 | Нет макетов главной для **телефона** (`phone-home.html`) и **раскладушки / планшета** | Макеты | `plasma-tv:docs/design/design/screens/` | Создать и утвердить в Plasma (до KILN-09); в Kiln прогнать через `tools/mockup-css-inventory.py` |
| 2 | Нет явной отметки об утверждении 13 ТВ-макетов главной; мелкие расхождения в самих макетах (`sync-indicator-home.html` нефокусируемый блок 260 px vs ДС §7.8; `state-home-loading.html` ритм до v2; круги rail 72 px vs 80 px) | Макеты | `plasma-tv:docs/design/design/screens/` | Зафиксировать утверждение и выровнять макеты в Plasma (вне правки Kiln) |
| 3 | `display: grid`, `grid-template-columns` и `hyphens: auto` в телефонных макетах-ориентирах (`phone-search.html:24–25`, `phone-details.html:33`) | CSS | `spec/css/catalog.json` (`deferred`/`rejected`) | **Заменить в макете** на `flex-wrap` (или колонки flex) и обычный перенос без `hyphens`, согласно решению 2026-12-21 |
| 4 | Нет `mask-image` в каталоге CSS для левой альфа-маски `MediaRow` (`DstIn` 72…100 dp, ДС §7.3) | CSS | `spec/css/catalog.json` vs ДС §7.3 | **Добавить в каталог** (узкое подмножество `mask-image: linear-gradient(…)` с пометкой `expensive` / кэш-слой) либо вынести маску в опцию `VirtualList` (см. Q2) |
| 5 | В `spec/css/tokens-v2.json` нет базовых цветов палитры (`surface1`, `surface2`, `textSecondary`, `textTertiary`, `warning`, бейджи IMDb/TMDB, scrim-альфы) | Токены CSS | `spec/css/tokens-v2.json` | **Добавить в каталог/тему** (проектный файл `tokens.json` приложения Plasma или расширение контрольного набора в `spec/css/`) |
| 6 | Расхождение поведения `Back` в раскрытом rail на Главной: ДС §7.1 («вправо или Назад → rail сворачивается») vs `spec/focus/contract.md` и `root-back.json` («Back на рельсе Главной → системный выход») | Контракт фокуса | ДС §7.1 vs `spec/focus/contract.md` | **Согласовать с владельцем** (см. Q4) |
| 7 | Нет сценариев в `spec/focus/scenarios/` для: (a) обхода 6–7 пунктов rail и `profile`; (b) `RowRetryTile` → OK → фокус на первую новую карточку; (c) упора `Right` в скелеты хвоста; (d) фокусируемого блока «Обновляем данные…» и передачи фокуса; (e) баннера оффлайна над рядами + пустого ряда; (f) стартового экрана скелета (`anchor` → 1-я карточка); (g) отмены touch-press при скролле | Сценарии фокуса | `spec/focus/scenarios/` | **Добавить в контракты** (отдельной задачей после решения Q1–Q4); долгий OK на карточке «Продолжить» можно отнести **вне первого среза** главной, если контекстное меню идёт позже |
| 8 | `clip-path: polygon(…)` (34× в ТВ-макетах) и `@font-face` / тег-селекторы `html`/`body`/`a` | CSS (обвязка макетов) | `home.html:10–21` и др. | Не требуют правок каталога: `clip-path` только в заглушках artwork, `@font-face` и тег-селекторы — HTML-обвязка макетов |

## 5. Проверки

| Команда | Код выхода | Время | Итог |
| --- | ---: | ---: | --- |
| `python3 tools/mockup-css-inventory.py <13 ТВ-макетов главной>` | 0 | < 1 с | 5 446 деклараций, 46 свойств, 0 неизвестных/отклонённых UI-свойств |
| `python3 tools/mockup-css-inventory.py <phone-mine.html> <phone-search.html>` | 0 | < 1 с | 673 декларации, найдены `display: grid`, `grid-template-columns` (отложено), `hyphens: auto` (отклонено) |
| `python3 tools/check-spec.py` | 0 | < 1 с | Контракты `spec/` валидны |
| `python3 tools/check-privacy.py` | 0 | < 1 с | `privacy: 0 hits` |

## Открытые вопросы

1. **Q1. Когда и в каком составе появятся утверждённые макеты главной для телефона, раскладушки и планшета в Plasma?** Сейчас в Plasma их нет; до их утверждения KILN-02 закрыт только для ТВ-формы.
2. **Q2. Как выражать левую альфа-маску `MediaRow` (ДС §7.3): добавить узкий `mask-image: linear-gradient(…)` в `spec/css/catalog.json` или оставить свойством компонента/примитива `VirtualList`?**
3. **Q3. Какие из 7 недостающих сценариев фокуса (§4, п. 7) обязательно включить в `spec/focus/scenarios/` до KILN-09, а какие (например, долгий OK с контекстным меню) оставить за пределами первого среза?**
4. **Q4. Что делает `Back` на Главной, когда rail раскрыт: сворачивает rail обратно в контент (как написано в ДС §7.1) или передаёт системный выход (как в `spec/focus/contract.md` и `root-back.json`)?**
