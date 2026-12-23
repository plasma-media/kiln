# «Главная» на Kiln по новому эталону (`kiln-plasma`)

> **Связанные:** эталон `bench/ui-proto/reference-plasma`, исходная точка `bench/ui-proto/kiln-home`, задание KILN-14.

Экран «Главная» из эталона `reference-plasma`, переписанный на TSX и CSS для компилятора Kiln
(плагин `app.kiln.android`): экран `web/src/screens/Home.tsx`, CSS-модуль `Home.module.css`,
маршрут `web/src/routes/index.ts`, логика `web/src/data/fixture.ts`. Данные — фикстура по HTTP
из `baseUrl` (сервер `bench/ui-proto/fixture/`).

## Сборка (из корня репозитория)

```sh
./gradlew -p bench/ui-proto/kiln-plasma assembleRelease --no-daemon
```

Одна сборка: applicationId `app.plasmatv.proto.kilnplasma`, метка «Kiln» (до KILN-27 было две, с суффиксами
`.flexbox` и `.kilnflex`).

DOM-сборка (проверка без устройства):

```sh
node cli/bin/kiln.mjs build --config bench/ui-proto/kiln-plasma/kiln.config.json --target dom --out /tmp/kiln14-dom
```

## Не хватает в Kiln

- `LocalKilnImage` не умеет tint — цвета иконок меню запечены в скопированный XML:
  активная `strokeColor #FFC7B6F7`, остальные `#FFB9B7C6`; знак `ic_plasma_mark` не тронут.
- Предупреждение компилятора (сборку не блокирует): `KCSS0011` (стоимость `mask-image` на ТВ — измерить).