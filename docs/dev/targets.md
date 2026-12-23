# Цели: контракт и добавление

> **Цель:** что такое цель, контракт `KilnTarget` и как добавить новую без правок `core`.
> **Статус:** действует
> **Обновлено:** 2026-12-23 · **Решения:** 2026-12-23 (ядро и цели)
> **Связанные:** [сборка](build.md), [решения](../decisions.md), [пример `outline`](../../conformance/targets/outline.ts)

## Что такое цель

Цель — компилятор одной платформы: берёт IR проекта и печатает её файлы. `compose` (Android) и `dom` (веб, Tizen/webOS) — цели. Цель не знает о других целях и о `cli`; зависимость односторонняя: цель → ядро.

## Контракт

`@plasma-media/kiln-core/target` экспортирует `KilnTarget`:

- `id` — имя в `--target` и в диагностике `KTGT0001`;
- `platforms: readonly string[]` — значения `usePlatform()` и `--platform`, первая — по умолчанию. Имена объявляет цель: в `core` их нет. Для типов цель дополняет `PlatformRegistry` своим `platforms.d.ts`, а `cli/types.d.ts` подключает его ([платформы](platform.md));
- `capabilities: Record<Capability, SupportStatus>` — полная карта возможностей (примитивы, хуки, `routes`, `translations`, `timers`, `virtualList`, `focus`): `"implemented"` или `{ unsupported: текст }`. Список собран из `core/api/index.d.ts`; `Record` нарочно полный — добавили возможность в ядро, `typecheck` падает у каждой цели, пока она не объявит статус;
- `cssSupport(property)` — статус CSS-свойства;
- `check(input): Diagnostic[]` — запреты, верные только для этой цели;
- `emit(input): Map<string, string>` — все файлы цели: путь → содержимое.

Перед `check` и `emit` ядро вызывает `foldPlatform` (`core/target/platform.ts`): в `views` остаются только ветки платформы сборки, в `views[].edits` — те же решения для целей, печатающих `.tsx`; `input.platform` называет платформу. Формат дерева не меняется.

`TargetInput` несёт IR, `css`, `views`, `logic`, `translations`, `routes`, `contractsPackage` и `cssChecks` — помощники ядра для CSS-проверок цели (замыкания над интерналами разбора, без копирования логики).

## Проверка

`checkTarget(target, input)` в `core/target/usage.ts`: `collectUsage` находит, какие возможности и CSS-свойства использует проект и где первое место использования; на каждую использованную неподдержанную — диагностика `KTGT0001` (`<что> не поддержано целью <id>: <текст>`) с файлом, строкой и колонкой, плюс `target.check(input)`. `kiln check --config` прогоняет его для целей проекта без записи ([сборка](build.md)).

## Как добавить новую цель

1. Папка `targets/<имя>/` с `index.ts`, экспортирующим `KilnTarget`.
2. Одна строка в реестре `cli/src/index.ts`: `const targets = { …, <имя> }`; свои платформы — `platforms.d.ts`, ссылка на него в `cli/types.d.ts` и `cliTypeUrls`.
3. Новые файлы компилятора — во входы Gradle (`compilerInputs`) проектов, которые её собирают.

Правки `core` не нужны — это и есть критерий развязки.

## Пример: `outline`

`conformance/targets/outline.ts` — проверочная третья цель, печатающая дерево экрана текстом. Поддерживает только `Box`, `Text`, `Show`, `For`; остальное объявляет неподдержанным. Тесты `conformance/targets/outline.test.ts`: проект из `Box`/`Text` печатается и не даёт `KTGT0001`; проект с `Image` даёт `KTGT0001` с верной строкой. Файлов `core` пункт не меняет.

## Открытые вопросы

Нет.