# «Главная» на Kiln по новому эталону (`kiln-plasma`)

> **Связанные:** эталон `bench/ui-proto/reference-plasma`, исходная точка `bench/ui-proto/kiln-home`, задание KILN-14.

Экран «Главная» из эталона `reference-plasma`, переписанный на TSX и CSS для компилятора Kiln
(плагин `app.kiln.android`): экран `web/src/screens/Home.tsx`, CSS-модуль `Home.module.css`,
маршрут `web/src/routes/index.ts`, логика `web/src/data/fixture.ts`. Данные — фикстура по HTTP
из `baseUrl` (сервер `bench/ui-proto/fixture/`).

## Две сборки (из корня репозитория)

Раскладку flex выбирает переменная `KILN_FLEX_CONTAINER` (её читает и компилятор Kiln);
две сборки стоят на ТВ рядом:

```sh
KILN_FLEX_CONTAINER=flexbox ./gradlew -p bench/ui-proto/kiln-plasma assembleRelease --no-daemon
KILN_FLEX_CONTAINER=kilnflex ./gradlew -p bench/ui-proto/kiln-plasma assembleRelease --no-daemon
```

`flexbox` — Google FlexBox (значение по умолчанию), applicationId `…kilnplasma.flexbox`,
метка «Kiln FlexBox»; `kilnflex` — своя раскладка Kiln, заработает после KILN-12,
applicationId `…kilnplasma.kilnflex`, метка «Kiln KilnFlex».

DOM-сборка (проверка без устройства):

```sh
node packages/cli/bin/kiln.mjs build --config bench/ui-proto/kiln-plasma/kiln.config.json --target dom --out /tmp/kiln14-dom
```

## Не хватает в Kiln

- Таймеров нет — раскрытие карточки сделано задержкой перехода:
  `transition: width 200ms cubic-bezier(…) 1500ms` и `@starting-style` +
  `transition: opacity 200ms linear 1500ms` для слоя открытой карточки.
- `LocalKilnImage` не умеет tint — цвета иконок меню запечены в скопированный XML:
  активная `strokeColor #FFC7B6F7`, остальные `#FFB9B7C6`; знак `ic_plasma_mark` не тронут.
- Задержка героя 700 мс — следующий этап; точка входа — `selectHero(itemId)`.
- Предупреждения компилятора (сборку не блокируют): `KCSS0015` на `.badge`
  (overflow:hidden в flex-строке не сжимается ниже минимальной ширины контента)
  и `KCSS0011` (стоимость `mask-image` на ТВ — измерить).