# Проверка в редакторе

> **Цель:** подключить oxlint, oxfmt и Stylelint к приложению и знать, что видит только сборка.
> **Статус:** действует
> **Обновлено:** 2026-12-24 · **Решения:** 2026-12-23
> **Связанные:** [интерфейс](ui.md#элементы), [CSS](css.md), [сборка](build.md)

Настройки лежат в пакете `@plasma-media/kiln`, своих плагинов нет: только встроенные
правила. Списки строятся из каталогов компилятора при чтении настроек.

## Подключение

Инструменты — зависимости разработки приложения (проверены эти версии):

```sh
pnpm add -D oxlint@1.99.0 oxfmt@0.84.0 stylelint@18.2.0
```

Три файла в корне приложения:

```js
// oxlint.config.ts
import kiln from "@plasma-media/kiln/oxlint";
export default { extends: [kiln] };
```

```js
// oxfmt.config.mjs
import kiln from "@plasma-media/kiln/oxfmt";
export default kiln;
```

```js
// stylelint.config.mjs
export default { extends: ["@plasma-media/kiln/stylelint"] };
```

`oxfmt` не умеет `extends`, поэтому настройки экспортируются объектом. Если
приложение собирает не все цели, список свойств можно расширить:

```js
import { kilnStylelint } from "@plasma-media/kiln/stylelint";
export default kilnStylelint({ targets: ["compose"] });
```

Типы — отдельно: [`tsconfig` пакета](ui.md). Незнакомый тег и атрибут подчёркивают
уже они, `oxlint` добавляет понятное сообщение.

Запуск — по папке экранов, а не по всему приложению: оболочке веба Solid и DOM
разрешены.

```sh
pnpm exec oxlint -c oxlint.config.ts src/screens
pnpm exec oxfmt -c oxfmt.config.mjs --check src/screens
pnpm exec stylelint 'src/**/*.module.css'
```

## Редакторы

Ставятся официальные расширения, настройки они берут из тех же файлов:

- VS Code: `oxc.oxc-vscode` (oxlint и oxfmt), `stylelint.vscode-stylelint`;
- JetBrains: плагин Oxc; Stylelint встроен
  (Settings → Languages & Frameworks → Style Sheets → Stylelint).

В редакторах это руками не проверялось, проверен запуск из командной строки.

## Что видит только сборка

Линтер не отклоняет то, что сборка принимает (тест `conformance/targets/lint.test.ts`;
свои правила `oxlint` из категории `correctness`, например неиспользуемое имя,
действуют как обычно). Обратное бывает:

- значения CSS вне списков слов: цвета, длины в неверном месте, число частей
  сокращения, `var()` на необъявленный токен, единицы в `@media`, вложенные правила;
- значения `steps()`, `matrix()`, `skew()`, `font-family: monospace` и
  `visibility: visible`;
- связь CSS с TSX: `scroll-snap-*`, `scroll-padding`, `scroll-behavior` не на
  прокручиваемом элементе (`KCSS0020`), правила прокрутки и блока (`KCSS0026`,
  `KCSS0027`), `position: absolute` без позиционированного родителя, достижимые
  варианты стилей, наследование;
- чужие пакеты вне списка (`solid-js`, `react`, `vue`, `svelte`, `preact`,
  `@angular/*`, `@tanstack/*`), глобальные имена вне списка хоста;
- типы, переводы, маршруты и профиль логики.

## Лицензии

`oxlint`, `oxfmt`, `stylelint` — MIT. В пакет Kiln они не входят: это
необязательные `peerDependencies`.
