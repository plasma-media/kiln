# Текст Compose и эталон Chromium

> **Цель:** описать источник Inter, вход текста и проверку метрик.
> **Статус:** черновик
> **Обновлено:** 2026-12-21 · **Решения:** 2026-12-21
> **Связанные:** [раскладка](layout.md), [дизайн-система](../design/plasma-design-system.md), [замеры KILN-04b2](../reviews/KILN-04b2.md)

## Inter 4.1

Четыре немодифицированных статических TTF взяты из `extras/ttf/`
официального архива `https://github.com/rsms/inter/releases/download/v4.1/Inter-4.1.zip`
(конечный HTTP 200 через `curl -sI -L`). Android загружает шрифты
как assets, Chromium подключает те же байты через `@font-face`.
[TTF и SIL OFL 1.1](../../packages/runtime-compose/src/main/assets/inter).

| Файл | Вес | SHA-256 |
| --- | ---: | --- |
| `inter_regular.ttf` | 400 | `40d692fce188e4471e2b3cba937be967878f631ad3ebbbdcd587687c7ebe0c82` |
| `inter_medium.ttf` | 500 | `97ad806f526e41546d46365bb3a393145f75b7b1568913db74549ad8b8dba872` |
| `inter_semibold.ttf` | 600 | `78a843fade9d4612a5567302fb595b56976eb5fcebf4fea5a5912d638bafcde3` |
| `inter_bold.ttf` | 700 | `288316099b1e0a47a4716d159098005eef7c0066921f34e3200393dbdb01947f` |
| `OFL.txt` (`LICENSE.txt` из архива) | — | `262481e844521b326f5ecd053e59b98c8b2da78c8ee1bdbb6e8174305e54935a` |

У всех четырёх файлов `unitsPerEm = 2048`, метрики `hhea` и `OS/2 sTypo`
совпадают: подъём 1984, спуск −494, промежуток 0. В cmap каждого файла
есть ё, й, ъ, і, ї, є, ґ, Ә, Ғ, Қ, Ң, Ө, Ұ, Ү, Һ, І.

## Kotlin API и проверка

`LayoutNode(text = KilnText(...))` формирует текстовый лист. Передавайте
разрешённые значения размера, высоты строки и трекинга в sp.
Текст передаёт в flex измеряемую минимальную и максимальную ширину,
высоту и baseline после переноса. Для текста используются
`includeFontPadding = false` и центрирование интерлиньяжа. Ширина
и высота из замера Compose сопоставляются с DOM, baseline в Chromium
считывается относительно начала коробки через нулевой строчный маркер.
Допуск 1 dp покрывает округление измерения и размещения Compose до целого px
при плотности 1.

Для генерации используется Chromium из Playwright с `--only-shell`.
`PLAYWRIGHT_BROWSERS_PATH` должен указывать на один и тот же кэш при
установке, генерации и `--check`. [Команды установки](layout.md#стенд).

## Открытые вопросы

Q1. При `displayL` 40/46 sp измерение Compose даёт 96 dp для двух строк
и baseline 39 dp. Chromium даёт 92 dp и baseline 37 dp. Допуск 1 dp
превышен при стандартном режиме и при явном `LineHeightStyle.Mode.Fixed`.
