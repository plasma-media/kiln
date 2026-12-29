# KILN-90. Карточка сохраняет траекторию при изменении списка во время прокрутки

## Причина и исправление

В копии дефекта Plasma при двух нажатиях с интервалом 350 мс на последнем кадре до сжатия `scrollLeft` был 362, а край карточки — на 93 px. На следующем кадре трасса записи показала два вызова в той же миллисекунде.

| Кто записал позицию | Ширина первой карточки, px | `scrollLeft` до → после, px | Край целевой карточки после, px |
| --- | ---: | ---: | ---: |
| Кадр анимации | 112 | 362 → 356 | −88 |
| Поправка после измерения `VirtualList` | 112 | 356 → 169 | 99 |

Первый вызов уже видел ширину 112 px и считал новую цель позади текущей позиции 362 px. Пружина отбросила прежнюю скорость и сделала шаг назад. Следом список вычел 187 px, а в отрисованный кадр попало движение с 93 до 99 px.

В [рантайме прокрутки](../../targets/web/runtime/src/scroll-snap.ts) кадр измеряет положение начала цели в координатах содержимого, прибавляя фактическую прокрутку к положению цели в области просмотра. Изменение этой координаты переносит дробную позицию пружины перед вычислением шага. Скорость переходит на перенесённую траекторию, а при новом фокусе пружина получает новую цель. Отдельное чтение для той же цели при уведомлении о размере больше не требуется.

Во время движения [`VirtualList`](../../targets/web/emit/ui.ts) измеряет элементы и обновляет внутренние смещения, а перенос прокрутки выполняет анимация. В кадре со сдвигом список ждёт замеров перед пересчётом окна по новой позиции. Иначе при повторном росте старая оценка размера могла исключить выросший элемент из окна ещё до его измерения. Если цель достигнута в кадре со сдвигом, анимация удерживает управление до следующего кадра, чтобы позднее уведомление о размере не применило компенсацию второй раз. После завершения снова действуют CSS-привязка и поправки якоря списка. Касание, колесо и нажатие на полосу прокрутки освобождают контейнер.

## Что может заметить приложение

При двух быстрых переходах вправо раскрытая карточка перед фокусом может свернуться посреди прокрутки. Карточка с фокусом теперь продолжает движение к прежнему месту на экране. То же относится к росту, вставкам и удалениям перед ней. Прокрутка с `scroll-behavior: auto`, мгновенное восстановление фокуса и порядок обхода следуют прежним правилам.

## Копия дефекта Plasma

Chromium 145.0.7632.6, 960×540, DPR 2. Собрал копию минимального проекта через Vite, прогнал `node drive2.mjs <интервал>`. Числа измерены по левому краю целевой карточки после отрисовки.

| Интервал между нажатиями | До исправления | После исправления |
| ---: | --- | --- |
| 350 мс, 3 прогона | По одному кадру назад на 6 px во всех трёх | 0 кадров назад во всех трёх |
| 500 мс | 0 кадров назад | 0 кадров назад |
| 700 мс | 0 кадров назад | 0 кадров назад |

В первом прогоне после исправления край карточки сместился с 112 до 93 и затем до 74 px. Первая карточка сжалась между этими первыми двумя замерами.

Во всех прогонах первая карточка перед нажатием имела ширину 299 px, после сжатия — 112 px. Целевая карточка останавливалась на 8 px, при `scrollLeft = 260`.

## Регрессия и мутации

[`follow.mjs`](../../conformance/follow.mjs) сравнивает координату карточки в каждом кадре с траекторией той же прокрутки при постоянной раскладке. Playwright ведёт часы страницы, а CSS-переход измеряется по управляемому времени браузерной анимации. Для обоих контейнеров и обеих осей проверены интервалы 350, 500 и 700 мс, сжатие на кадрах 4, 2 и 11 соответственно, три изменения размера подряд, плавный переход и вставка с удалениями. Сохранились проверки остановки, смены направления и захвата прокрутки пользователем.

Первый тест на `main` упал до правки на горизонтальном `VirtualList`: на пятом кадре ожидалось 61 px, получено 49 px. После расширения матрицы та же проверка снова упала на `main` (exit 1, 22 с).

| Мутация | Проверка, которая её поймала | Exit, время |
| --- | --- | --- |
| Пропустить перенос позиции | При 350 мс край перелетел 8 px и оказался на −87 px | 1, 7 с |
| Обнулить скорость после переноса | При 350 мс на кадре сжатия ожидалось 76 px, получено 89 px | 1, 7 с |
| Вернуть поправку `VirtualList` поверх переноса пружины | При 350 мс край вернулся с 94 до 263 px | 1, 7 с |

В отдельном прогоне с перехватом чтений `getBoundingClientRect` целевой карточки и контейнера каждый из них читался максимум один раз на кадр. Для обоих контейнеров за десять тактов после остановки вызовов `requestAnimationFrame` было 0 (exit 0, 25 с).

## Диагностика `three rights`

На `c6d7e6e` (до KILN-89) левая граница дошла до 107 px и вернулась к 231 px. Упали все три утверждения. На `4fc77a6` (KILN-89) сценарий прошёл 12 из 12 прогонов. При более сильной конкуренции за CPU после исправления прокрутки старый сценарий упал в 4 из 10 прогонов. Само исправление KILN-90 не устраняло этот сбой проверки.

[`plasma-row.mjs`](../../conformance/plasma-row.mjs) теперь задаёт фокус через таймеры страницы с интервалом 100 мс, продвигает время JS и CSS на 16 мс за шаг и снимает геометрию после браузерного цикла отрисовки. Проверки монотонности, перелёта и порядка прихода со сжатием сохранены.

Для каждого запуска использовал `fnm exec --using=26.15.0 node conformance/plasma-row.mjs` с браузерами из общего кэша Playwright. Процессы теста и два фоновых процесса `yes` привязаны через `taskset` к одной паре логических CPU. Параллельные прогоны пользовались отдельными копиями репозитория. Полные журналы приведены ниже.

| Вариант | Прошли |
| --- | ---: |
| До KILN-89, настенные часы | 0/1 |
| KILN-89, настенные часы | 12/12 |
| KILN-90, настенные часы | 6/10 |
| KILN-90, управляемые часы до уточнения обновления окна | 10/10 |
| KILN-90, управляемые часы с итоговым исправлением | 10/10 |

В диагностическом прогоне со сбоем браузер получил команды на 5, 181 и 361 мс. Интервалы выросли до 176 и 180 мс. На 925 мс край карточки с фокусом был на 107,27 px, а сжатие уже шло. На 950 мс при включённом `scroll-snap-type: mandatory` поправка списка сдвинула `scrollLeft` с 693 к запрошенным 597,98 px, браузер записал 569 px. На следующем измерении край карточки был на 230,67 px, фокус оставался на той же карточке. Это проявление компенсации после остановки, при CSS-привязке и пропусках кадров под нагрузкой. Исправление непрерывной траектории оставляет прежнее поведение списка после окончания анимации.

С управляемыми часами `three rights` дошёл за 512–528 мс и начал сжиматься на 672 мс.

## Снимок и проверки

`fnm exec --using=26.15.0 node .orchestration/snapshot.mjs "$PWD" <выход.json>` создал 478 записей без ошибок сборки. Сравнение с `.orchestration/base90.json` даёт шесть различий. Во всех шести случаях это `dom flexbox → dom/ui-primitives.tsx`: общий шаблон DOM-примитивов содержит изменения `VirtualList`.

| Конфигурация | Отличие |
| --- | --- |
| `bench/kiln-flex/kiln.config.json` | `dom/ui-primitives.tsx` |
| `bench/ui-proto/kiln-home/kiln.config.json` | `dom/ui-primitives.tsx` |
| `bench/ui-proto/kiln-plasma/kiln.config.json` | `dom/ui-primitives.tsx` |
| `fixtures/basic/kiln.config.json` | `dom/ui-primitives.tsx` |
| `fixtures/basic/scenario.kiln.config.json` | `dom/ui-primitives.tsx` |
| `fixtures/basic/ui.kiln.config.json` | `dom/ui-primitives.tsx` |

Обновлён [JS golden примитивов](../../cli/test/golden/ui/ui-primitives.mjs). Остальные 472 записи совпали, включая вывод Compose.

Инструменты — Node 26.15.0, pnpm 12.5.1, Playwright 1.58.2. Для адресных проверок использовался `fnm exec --using=26.15.0 node conformance/<файл>.mjs` с кэшем Chromium для Playwright.

| Файл | Exit, время |
| --- | --- |
| `follow.mjs` | 0, 200 с, и в составе `h-ui` |
| `scroll.mjs` | 0, 36 с |
| `behaviour.mjs` | 0, 137 с в повторном изолированном прогоне |
| `plasma-row.mjs` | 0, в составе `h-ui` и в прогонах с управляемыми часами |
| `remote.mjs` | 0, 27 с |
| `platform.mjs` | 0, 12 с |

Первый параллельный запуск `behaviour.mjs` завершился ошибкой при чтении событий `menuCancel`. Повторный изолированный прогон прошёл. Промежуточный `h-ui` выявил преждевременный пересчёт окна при повторном росте (41 с, exit 1). Трасса показала, что на кадре роста первый элемент исчез из DOM, а заполнитель остался шириной 112 px. Край целевой карточки сместился с 76 до −126 px. После исправления окно пересчитывается с новыми размерами. В трассах Chromium при изменениях размеров встречалось диагностическое сообщение `ResizeObserver loop completed with undelivered notifications`, в том числе на исходной сборке Plasma.

При высокой нагрузке на диск отдельные запуски `kiln34.mjs --check` исчерпали ожидание загрузки страницы и, в повторе, запуска Chromium. С копией кэша браузера в tmpfs этот сценарий прошёл на 54 экранах (exit 0, 60 с).

`K="$PWD" fnm exec --using=26.15.0 bash .orchestration/checks.sh` завершился со следующими результатами.

```text
install exit=0 0s
typecheck exit=0 2s
nodetest exit=0 296s
h-golden exit=0 27s
rt-logic exit=0 61s
h-variants exit=0 505s
h-focus exit=0 32s
h-contracts exit=0 10s
rt-compose exit=0 799s
gplugin exit=0 7s
androidapp exit=0 66s
kilnhome exit=0 30s
plasma exit=0 16s
testdiff exit=0 52s
h-ui exit=0 849s
h-scenario exit=0 4s
webapp exit=0 2s
why-ts exit=0 0s
why-lcss exit=0 0s
spec exit=0 0s
privacy exit=0 11s
ALLDONE
```

Физические устройства и эмулятор в проверках не использовались.

## Полные журналы `plasma-row.mjs` под нагрузкой

### До KILN-89

<details>
<summary>Прогон 1 · exit=1 · 96s</summary>

```text
right: place 418 416 406 322 254 183 148 128 121 112 110 108 107 107 107; arrives 332 ms, shrinks 490 ms
left: place -17 -14 1 43 70 84 93 99 103 105 107; arrives 327 ms, shrinks 485 ms
last card: place 795 795 795; arrives 0 ms, shrinks 482 ms
left near the end of ten: place -12 -9 6 47 73 86 95 100 103 106 107 125 141 152 160 173 175; arrives 665 ms, shrinks 483 ms
three rights: place 666 664 654 589 587 578 558 517 351 290 247 192 173 158 136 128 122 117 113 108 107 231 231 228; arrives 1517 ms, shrinks 754 ms
three lefts: place -265 -262 -247 -178 -164 -161 -148 -69 -66 -15 59 75 94 103 105 107; arrives 530 ms, shrinks 751 ms
new card before and after the collapse of the old one: 107 -> 107
node:internal/modules/run_main:111
    triggerUncaughtException(
    ^

AssertionError [ERR_ASSERTION]: three rights: not monotonic
three rights: overshoots
three rights: shrinks at 754 ms, arrives at 1517 ms

3 !== 0

    at conformance/plasma-row.mjs:259:10 {
  generatedMessage: false,
  code: 'ERR_ASSERTION',
  actual: 3,
  expected: 0,
  operator: 'strictEqual',
  diff: 'simple'
}

Node.js v26.15.0
```

</details>

### KILN-89, настенные часы

<details>
<summary>Прогон 1 · exit=0 · 96s</summary>

```text
right: place 418 399 309 265 228 197 156 142 132 125 116 111 110 108 107 107; arrives 383 ms, shrinks 494 ms
left: place -17 -9 7 26 59 71 80 88 93 100 102 103 105 106 107; arrives 336 ms, shrinks 496 ms
last card: place 795 795; arrives 0 ms, shrinks 513 ms
left near the end of ten: place -12 -5 30 46 72 81 88 97 100 102 104 105 106 107 125 141 152 166 170 175; arrives 670 ms, shrinks 502 ms
three rights: place 666 647 557 476 445 422 390 372 348 302 285 260 244 198 160 146 136 128 122 118 112 111 110 109 108 107 107 107 107 107 107; arrives 619 ms, shrinks 758 ms
three lefts: place -265 -257 -241 -222 -189 -177 -168 -152 -87 -56 -13 52 77 91 99 101 104 105 106 107; arrives 630 ms, shrinks 774 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 2 · exit=0 · 96s</summary>

```text
right: place 418 399 357 265 228 174 142 132 125 120 116 113 110 109 108 107 107 107; arrives 404 ms, shrinks 510 ms
left: place -17 -9 26 71 80 88 93 97 100 102 103 104 106 107; arrives 369 ms, shrinks 496 ms
last card: place 795; arrives 0 ms, shrinks 496 ms
left near the end of ten: place -12 -5 30 61 72 81 88 97 100 104 105 106 107 125 141 152 160 166 170 173 175; arrives 690 ms, shrinks 488 ms
three rights: place 666 647 605 557 514 445 414 378 319 297 279 266 248 200 179 161 137 122 115 111 109 108 107 107 107; arrives 573 ms, shrinks 718 ms
three lefts: place -265 -257 -241 -204 -189 -168 -152 -87 -56 -46 -38 -24 39 56 79 87 96 102 104 105 106 107; arrives 610 ms, shrinks 759 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 3 · exit=0 · 84s</summary>

```text
right: place 418 399 357 265 228 197 156 142 132 125 116 113 110 109 108 107 107; arrives 370 ms, shrinks 495 ms
left: place -17 -9 7 26 59 71 80 93 97 100 102 104 105 106 107; arrives 315 ms, shrinks 477 ms
last card: place 795 795 795; arrives 0 ms, shrinks 488 ms
left near the end of ten: place -12 -5 30 46 61 72 81 88 94 97 100 102 104 105 106 107 125 141 152 160 166 173 175; arrives 665 ms, shrinks 476 ms
three rights: place 666 647 605 557 513 476 445 414 378 346 297 279 258 182 149 138 129 115 110 108 107 107; arrives 581 ms, shrinks 724 ms
three lefts: place -265 -257 -240 -222 -204 -189 -177 -159 -135 -111 -90 -72 -58 -39 11 52 77 85 91 96 99 101 103 104 105 106 107; arrives 538 ms, shrinks 708 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 4 · exit=0 · 90s</summary>

```text
right: place 418 399 357 309 265 228 198 174 156 142 125 120 113 110 108 107 107; arrives 424 ms, shrinks 478 ms
left: place -17 -9 7 44 71 80 88 97 102 103 105 106 107; arrives 329 ms, shrinks 489 ms
last card: place 795 795; arrives 0 ms, shrinks 473 ms
left near the end of ten: place -12 -5 11 30 61 72 88 97 100 102 105 106 107 125 141 152 166 173 175; arrives 678 ms, shrinks 490 ms
three rights: place 666 647 605 557 476 397 304 259 251 194 158 145 127 117 114 112 109 108 107 107; arrives 583 ms, shrinks 766 ms
three lefts: place -265 -257 -222 -189 -177 -168 -130 -70 -46 -38 -3 39 69 79 92 99 103 105 106 107; arrives 583 ms, shrinks 737 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 5 · exit=0 · 85s</summary>

```text
right: place 418 399 357 309 265 228 197 174 156 132 125 120 116 113 111 110 108 107; arrives 360 ms, shrinks 487 ms
left: place -17 -9 7 26 59 71 88 93 97 100 103 104 105 106 107; arrives 332 ms, shrinks 477 ms
last card: place 795 795; arrives 0 ms, shrinks 479 ms
left near the end of ten: place -12 -5 12 30 46 61 72 82 88 94 97 100 102 104 105 106 107 125 141 152 160 166 170 173 175; arrives 650 ms, shrinks 479 ms
three rights: place 666 647 604 557 513 445 413 346 319 279 256 241 176 146 128 122 118 115 111 110 109 108 107 107; arrives 572 ms, shrinks 750 ms
three lefts: place -265 -257 -241 -222 -204 -189 -177 -159 -135 -111 -89 -72 -58 -47 -30 -7 16 37 54 67 78 86 92 96 99 102 103 104 105 106 107; arrives 547 ms, shrinks 710 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 6 · exit=0 · 93s</summary>

```text
right: place 418 399 357 265 197 174 142 132 125 116 113 110 109 108 107 107 107; arrives 370 ms, shrinks 484 ms
left: place -17 -9 8 26 44 71 80 93 97 100 103 104 105 106 107; arrives 352 ms, shrinks 487 ms
last card: place 795 795 795; arrives 0 ms, shrinks 510 ms
left near the end of ten: place -12 -5 12 30 46 72 81 88 97 100 102 104 105 106 107 125 152 160 170 175; arrives 682 ms, shrinks 477 ms
three rights: place 666 647 605 557 514 445 414 346 319 297 266 248 200 179 147 128 118 113 111 109 108 107 107; arrives 555 ms, shrinks 725 ms
three lefts: place -265 -257 -241 -204 -189 -142 -75 -48 -40 -3 55 79 92 99 103 105 106 107; arrives 580 ms, shrinks 727 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 7 · exit=0 · 85s</summary>

```text
right: place 418 399 357 309 265 228 197 174 156 142 132 125 120 116 113 111 110 108 107 107 107; arrives 372 ms, shrinks 484 ms
left: place -17 -9 7 26 44 59 71 80 93 97 100 103 104 106 107; arrives 326 ms, shrinks 486 ms
last card: place 795; arrives 0 ms, shrinks 485 ms
left near the end of ten: place -12 -5 11 30 46 61 72 81 88 94 97 100 102 104 105 106 107 125 141 152 160 166 170 173 175; arrives 660 ms, shrinks 484 ms
three rights: place 666 647 605 557 476 422 365 336 312 276 255 240 196 175 146 135 122 115 111 110 108 107 107; arrives 579 ms, shrinks 739 ms
three lefts: place -265 -257 -241 -204 -189 -177 -159 -135 -111 -90 -72 -58 -47 -31 -7 16 37 54 67 78 86 92 96 99 102 103 104 106 107; arrives 547 ms, shrinks 710 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 8 · exit=0 · 94s</summary>

```text
right: place 418 399 357 266 228 197 156 132 125 120 113 111 110 108 107 107; arrives 381 ms, shrinks 492 ms
left: place -17 -9 7 26 44 59 80 88 93 100 102 104 105 106 107; arrives 342 ms, shrinks 481 ms
last card: place 795 795 795; arrives 0 ms, shrinks 482 ms
left near the end of ten: place -12 -5 12 30 46 61 72 81 88 97 100 102 104 105 106 107 125 141 152 160 170 175; arrives 663 ms, shrinks 479 ms
three rights: place 666 647 605 557 513 445 414 319 279 266 224 179 147 137 128 115 111 110 109 108 107 107; arrives 596 ms, shrinks 728 ms
three lefts: place -265 -257 -241 -222 -177 -135 -72 -58 -39 -24 39 69 92 96 102 104 106 107; arrives 611 ms, shrinks 737 ms
new card before and after the collapse of the old one: 108 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 9 · exit=0 · 85s</summary>

```text
right: place 418 399 357 309 265 228 197 174 156 142 132 125 120 116 113 111 110 109 108 107 107; arrives 362 ms, shrinks 472 ms
left: place -17 -9 7 26 44 59 71 80 93 97 102 103 104 105 106 107; arrives 339 ms, shrinks 481 ms
last card: place 795 795; arrives 0 ms, shrinks 488 ms
left near the end of ten: place -12 -5 11 30 46 61 72 81 88 93 97 100 102 104 105 106 107 125 141 152 160 166 170 173 175; arrives 661 ms, shrinks 477 ms
three rights: place 666 647 605 514 446 413 346 296 279 266 248 200 161 136 128 118 113 110 109 108 107 107; arrives 555 ms, shrinks 732 ms
three lefts: place -265 -257 -241 -222 -204 -189 -177 -159 -135 -111 -89 -72 -58 -39 -14 11 33 51 66 77 85 91 96 99 101 103 104 105 106 107; arrives 533 ms, shrinks 695 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 10 · exit=0 · 93s</summary>

```text
right: place 418 399 357 309 228 197 174 142 132 120 116 113 110 108 107 107 107; arrives 385 ms, shrinks 489 ms
left: place -17 -9 7 26 44 59 71 88 93 100 102 103 105 106 107; arrives 341 ms, shrinks 482 ms
last card: place 795 795 795 795; arrives 0 ms, shrinks 477 ms
left near the end of ten: place -12 -5 12 30 61 72 82 94 97 100 102 105 106 107 125 141 166 173 175; arrives 669 ms, shrinks 478 ms
three rights: place 666 647 605 557 513 476 437 329 304 270 226 180 148 129 123 115 113 110 109 108 107 107; arrives 554 ms, shrinks 731 ms
three lefts: place -265 -257 -241 -222 -189 -168 -152 -87 -70 6 49 75 90 99 103 105 106 107; arrives 619 ms, shrinks 743 ms
new card before and after the collapse of the old one: 108 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 11 · exit=0 · 85s</summary>

```text
right: place 418 399 357 309 265 228 197 174 156 142 132 125 120 116 113 111 110 109 108 107 107 107; arrives 362 ms, shrinks 491 ms
left: place -17 -9 7 26 44 59 71 88 93 97 102 104 105 106 107; arrives 328 ms, shrinks 472 ms
last card: place 795 795; arrives 0 ms, shrinks 493 ms
left near the end of ten: place -12 -5 12 30 46 61 72 81 88 94 97 100 102 104 105 106 107 125 141 152 160 166 170 173 175; arrives 663 ms, shrinks 484 ms
three rights: place 666 647 605 513 476 437 360 304 270 259 243 197 160 136 128 118 112 111 109 108 107 107 107; arrives 548 ms, shrinks 710 ms
three lefts: place -265 -257 -241 -222 -204 -189 -177 -159 -135 -111 -89 -72 -58 -47 -30 -7 16 37 54 67 78 86 92 96 99 102 103 104 105 106 107; arrives 546 ms, shrinks 710 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 12 · exit=0 · 93s</summary>

```text
right: place 418 399 309 228 174 142 132 120 116 111 110 109 108 107 107 107 107; arrives 376 ms, shrinks 501 ms
left: place -17 -9 7 26 44 59 71 88 93 97 100 103 105 106 107; arrives 348 ms, shrinks 483 ms
last card: place 795 795 795; arrives 0 ms, shrinks 491 ms
left near the end of ten: place -12 -5 12 30 46 61 81 88 97 100 102 105 106 107 125 152 166 173 175; arrives 696 ms, shrinks 485 ms
three rights: place 666 647 605 557 513 476 445 414 346 279 266 257 219 176 159 135 122 115 112 111 109 108 107 107; arrives 589 ms, shrinks 751 ms
three lefts: place -265 -257 -241 -204 -177 -135 -90 -58 -39 -3 55 79 92 96 102 104 105 106 107; arrives 622 ms, shrinks 760 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

### KILN-90, настенные часы

<details>
<summary>Прогон 1 · exit=0 · 109s</summary>

```text
right: place 418 399 265 174 132 116 110 108 107 107; arrives 438 ms, shrinks 500 ms
left: place -17 -9 7 59 88 97 103 106 107; arrives 439 ms, shrinks 484 ms
last card: place 795 795 795 795; arrives 0 ms, shrinks 513 ms
left near the end of ten: place -12 -5 30 72 94 100 104 105 106 107 125 141 160 170 175; arrives 698 ms, shrinks 498 ms
three rights: place 666 647 557 445 346 279 205 149 123 113 109 108 107 107; arrives 708 ms, shrinks 812 ms
three lefts: place -265 -257 -241 -189 -116 -60 -33 0 56 87 100 104 106 107; arrives 763 ms, shrinks 833 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 2 · exit=1 · 107s</summary>

```text
right: place 418 399 357 228 156 132 116 110 108 107; arrives 484 ms, shrinks 513 ms
left: place -17 -9 26 44 80 93 100 103 105 106 107; arrives 393 ms, shrinks 489 ms
last card: place 795; arrives 0 ms, shrinks 473 ms
left near the end of ten: place -12 -5 11 46 72 88 97 102 105 106 107 141 152 170 175; arrives 694 ms, shrinks 506 ms
three rights: place 666 647 605 476 360 285 207 150 123 113 109 108 107 231 355 340 233 160 127 114; arrives 1504 ms, shrinks 810 ms
three lefts: place -265 -257 -241 -189 -116 -60 -33 21 69 92 102 105 106 107; arrives 705 ms, shrinks 807 ms
new card before and after the collapse of the old one: 107 -> 107
node:internal/modules/run_main:111
    triggerUncaughtException(
    ^

AssertionError [ERR_ASSERTION]: three rights: not monotonic
three rights: overshoots
three rights: shrinks at 810 ms, arrives at 1504 ms

3 !== 0

    at conformance/plasma-row.mjs:259:10 {
  generatedMessage: false,
  code: 'ERR_ASSERTION',
  actual: 3,
  expected: 0,
  operator: 'strictEqual',
  diff: 'simple'
}

Node.js v26.15.0
```

</details>

<details>
<summary>Прогон 3 · exit=0 · 109s</summary>

```text
right: place 418 399 310 198 142 120 113 109 108 107; arrives 489 ms, shrinks 502 ms
left: place -17 -9 7 44 80 93 102 104 106 107; arrives 445 ms, shrinks 488 ms
last card: place 795 795 795 795; arrives 0 ms, shrinks 501 ms
left near the end of ten: place -12 -5 11 61 88 100 105 106 107 141 152 166 175; arrives 679 ms, shrinks 493 ms
three rights: place 666 647 605 476 360 285 207 150 123 113 109 108 107 107 107; arrives 736 ms, shrinks 776 ms
three lefts: place -265 -257 -241 -189 -116 -60 -33 21 69 92 102 104 106 107; arrives 760 ms, shrinks 833 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 4 · exit=1 · 107s</summary>

```text
right: place 418 399 357 228 174 132 116 110 108 107; arrives 511 ms, shrinks 527 ms
left: place -17 -9 7 44 80 93 100 103 106 107; arrives 387 ms, shrinks 482 ms
last card: place 795 795 795; arrives 0 ms, shrinks 478 ms
left near the end of ten: place -12 -5 12 46 81 97 102 105 106 107 125 141 160 170 173 175; arrives 716 ms, shrinks 487 ms
three rights: place 666 647 604 475 360 285 251 194 145 122 112 109 108 107 231 223 170 134 117 111 108; arrives 1507 ms, shrinks 850 ms
three lefts: place -265 -257 -241 -189 -116 -60 -33 0 56 87 100 104 106 107; arrives 695 ms, shrinks 793 ms
new card before and after the collapse of the old one: 107 -> 107
node:internal/modules/run_main:111
    triggerUncaughtException(
    ^

AssertionError [ERR_ASSERTION]: three rights: not monotonic
three rights: shrinks at 850 ms, arrives at 1507 ms

2 !== 0

    at conformance/plasma-row.mjs:259:10 {
  generatedMessage: false,
  code: 'ERR_ASSERTION',
  actual: 2,
  expected: 0,
  operator: 'strictEqual',
  diff: 'simple'
}

Node.js v26.15.0
```

</details>

<details>
<summary>Прогон 5 · exit=0 · 109s</summary>

```text
right: place 418 399 357 228 156 125 113 110 108 107 107 107 107; arrives 473 ms, shrinks 514 ms
left: place -17 -9 26 59 88 100 104 106 107; arrives 448 ms, shrinks 501 ms
last card: place 795 795; arrives 0 ms, shrinks 494 ms
left near the end of ten: place -12 -5 30 61 88 100 104 106 107 141 152 170 175; arrives 703 ms, shrinks 506 ms
three rights: place 666 647 605 476 422 336 276 204 149 123 113 109 108 107 107; arrives 785 ms, shrinks 811 ms
three lefts: place -265 -257 -222 -177 -111 -58 -39 19 69 92 99 104 106 107; arrives 761 ms, shrinks 825 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 6 · exit=0 · 106s</summary>

```text
right: place 418 399 309 197 142 120 111 108 107; arrives 537 ms, shrinks 557 ms
left: place -17 -9 7 59 80 97 103 106 107; arrives 394 ms, shrinks 492 ms
last card: place 795 795 795; arrives 0 ms, shrinks 486 ms
left near the end of ten: place -12 -5 12 47 72 88 97 102 105 106 107 125 141 160 170 175; arrives 681 ms, shrinks 501 ms
three rights: place 666 647 557 445 346 279 205 149 129 115 110 108 107 107; arrives 694 ms, shrinks 802 ms
three lefts: place -265 -257 -241 -189 -142 -93 -48 15 67 92 102 105 106 107; arrives 638 ms, shrinks 784 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 7 · exit=0 · 108s</summary>

```text
right: place 418 399 357 228 156 125 113 110 108 107; arrives 493 ms, shrinks 512 ms
left: place -17 -9 7 59 80 97 100 103 106 107; arrives 399 ms, shrinks 485 ms
last card: place 795 795 795; arrives 0 ms, shrinks 495 ms
left near the end of ten: place -12 -5 46 81 88 97 102 105 106 107 125 152 173 175; arrives 704 ms, shrinks 500 ms
three rights: place 666 647 605 476 422 365 311 264 199 147 122 115 110 108 107 107; arrives 687 ms, shrinks 781 ms
three lefts: place -265 -257 -240 -189 -116 -60 -33 21 69 92 100 104 106 107; arrives 737 ms, shrinks 840 ms
new card before and after the collapse of the old one: 107.453125 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 8 · exit=1 · 107s</summary>

```text
right: place 418 399 309 197 156 125 116 110 108 107; arrives 576 ms, shrinks 579 ms
left: place -17 -9 26 59 88 100 104 106 107; arrives 420 ms, shrinks 496 ms
last card: place 795 795 795; arrives 0 ms, shrinks 491 ms
left near the end of ten: place -12 -5 12 46 72 88 97 104 105 106 107 125 141 160 173 175; arrives 696 ms, shrinks 493 ms
three rights: place 666 647 557 445 346 279 205 149 123 113 109 108 107 231 223 170 134 117 111 108 107; arrives 1439 ms, shrinks 809 ms
three lefts: place -265 -257 -204 -168 -107 -56 -32 -20 41 79 97 103 105 106 107; arrives 762 ms, shrinks 804 ms
new card before and after the collapse of the old one: 107 -> 107
node:internal/modules/run_main:111
    triggerUncaughtException(
    ^

AssertionError [ERR_ASSERTION]: three rights: not monotonic
three rights: shrinks at 809 ms, arrives at 1439 ms

2 !== 0

    at conformance/plasma-row.mjs:259:10 {
  generatedMessage: false,
  code: 'ERR_ASSERTION',
  actual: 2,
  expected: 0,
  operator: 'strictEqual',
  diff: 'simple'
}

Node.js v26.15.0
```

</details>

<details>
<summary>Прогон 9 · exit=1 · 109s</summary>

```text
right: place 418 399 357 228 156 132 116 110 108 107 107; arrives 466 ms, shrinks 497 ms
left: place -17 -9 7 59 88 100 104 106 107; arrives 550 ms, shrinks 564 ms
last card: place 795 795; arrives 0 ms, shrinks 497 ms
left near the end of ten: place -12 -5 12 61 81 97 100 105 106 107 141 152 166 175; arrives 678 ms, shrinks 500 ms
three rights: place 666 647 557 445 346 279 205 149 123 115 110 108 107 231 355 340 233 160 127 117 111; arrives 1511 ms, shrinks 811 ms
three lefts: place -265 -257 -222 -189 -116 -60 11 66 91 101 104 106 107; arrives 649 ms, shrinks 791 ms
new card before and after the collapse of the old one: 107 -> 107
node:internal/modules/run_main:111
    triggerUncaughtException(
    ^

AssertionError [ERR_ASSERTION]: three rights: not monotonic
three rights: overshoots
three rights: shrinks at 811 ms, arrives at 1511 ms

3 !== 0

    at conformance/plasma-row.mjs:259:10 {
  generatedMessage: false,
  code: 'ERR_ASSERTION',
  actual: 3,
  expected: 0,
  operator: 'strictEqual',
  diff: 'simple'
}

Node.js v26.15.0
```

</details>

<details>
<summary>Прогон 10 · exit=0 · 107s</summary>

```text
right: place 418 399 357 228 156 125 116 110 108 107; arrives 635 ms, shrinks 635 ms
left: place -17 -9 26 59 88 97 102 104 106 107; arrives 362 ms, shrinks 496 ms
last card: place 795 795; arrives 0 ms, shrinks 478 ms
left near the end of ten: place -12 -5 11 47 72 81 94 102 105 106 107 125 160 170 175; arrives 695 ms, shrinks 481 ms
three rights: place 666 647 558 446 346 279 249 194 145 122 112 109 108 107 107; arrives 821 ms, shrinks 848 ms
three lefts: place -265 -257 -241 -189 -116 -60 -33 0 56 87 100 104 106 107; arrives 704 ms, shrinks 792 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

### KILN-90, управляемые часы

<details>
<summary>Прогон 1 · exit=0 · 125s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 263 236 210 187 168 153 141 132 125 120 117 114 112 111 109 108 107 107 107; arrives 512 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -42 -18 7 29 47 62 74 82 89 94 98 100 102 104 105 106 107; arrives 512 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 2 · exit=0 · 125s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 427 401 370 342 317 296 280 260 234 209 186 167 153 141 132 125 120 117 114 112 110 109 108 107 107 107; arrives 528 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -42 -18 7 29 47 62 74 82 89 94 98 100 102 104 105 106 107; arrives 512 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 3 · exit=0 · 124s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 427 401 370 342 317 296 280 260 234 209 186 167 153 141 132 125 120 117 114 112 110 109 108 107 107 107; arrives 528 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -42 -18 7 29 47 62 74 82 89 94 98 100 102 104 105 106 107; arrives 512 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 4 · exit=0 · 124s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 427 401 370 342 317 296 280 260 234 209 186 167 153 141 132 125 120 117 114 112 110 109 108 107 107 107; arrives 528 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -50 -34 -11 12 33 50 64 75 83 90 94 98 100 102 104 105 106 107; arrives 528 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 5 · exit=0 · 125s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 263 236 210 187 168 153 141 132 125 120 117 114 112 111 109 108 107 107 107; arrives 512 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -50 -34 -11 12 33 50 64 75 83 90 94 98 100 102 104 105 106 107; arrives 528 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 6 · exit=0 · 124s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 270 252 228 204 183 165 151 140 131 125 120 116 114 112 110 109 108 107 107 107; arrives 528 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -50 -34 -11 12 33 50 64 75 83 90 94 98 100 102 104 105 106 107; arrives 528 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 7 · exit=0 · 124s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 263 236 210 187 168 153 141 132 125 120 117 114 112 111 109 108 107 107 107; arrives 512 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -42 -18 7 29 47 62 74 82 89 94 98 100 102 104 105 106 107; arrives 512 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 8 · exit=0 · 124s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 263 236 210 187 168 153 141 132 125 120 117 114 112 111 109 108 107 107 107; arrives 512 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -50 -34 -11 12 33 50 64 75 83 90 94 98 100 102 104 105 106 107; arrives 528 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 9 · exit=0 · 125s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 263 236 210 187 168 153 141 132 125 120 117 114 112 111 109 108 107 107 107; arrives 512 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -42 -18 7 29 47 62 74 82 89 94 98 100 102 104 105 106 107; arrives 512 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 10 · exit=0 · 124s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 427 401 370 342 317 296 280 260 234 209 186 167 153 141 132 125 120 117 114 112 110 109 108 107 107 107; arrives 528 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -42 -18 7 29 47 62 74 82 89 94 98 100 102 104 105 106 107; arrives 512 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

### KILN-90, управляемые часы с итоговым исправлением

<details>
<summary>Прогон 1 · exit=0 · 107s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 263 236 210 187 168 153 141 132 125 120 117 114 112 111 109 108 107 107 107; arrives 512 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -50 -34 -11 12 33 50 64 75 83 90 94 98 100 102 104 105 106 107; arrives 528 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 2 · exit=0 · 122s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 427 401 370 342 317 296 280 260 234 209 186 167 153 141 132 125 120 117 114 112 110 109 108 107 107 107; arrives 528 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -50 -34 -11 12 33 50 64 75 83 90 94 98 100 102 104 105 106 107; arrives 528 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 3 · exit=0 · 107s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 270 252 228 204 183 165 151 140 131 125 120 116 114 112 110 109 108 107 107 107; arrives 528 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -42 -18 7 29 47 62 74 82 89 94 98 100 102 104 105 106 107; arrives 512 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 4 · exit=0 · 121s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 263 236 210 187 168 153 141 132 125 120 117 114 112 111 109 108 107 107 107; arrives 512 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -42 -18 7 29 47 62 74 82 89 94 98 100 102 104 105 106 107; arrives 512 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 5 · exit=0 · 107s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 263 236 210 187 168 153 141 132 125 120 117 114 112 111 109 108 107 107 107; arrives 512 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -42 -18 7 29 47 62 74 82 89 94 98 100 102 104 105 106 107; arrives 512 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 6 · exit=0 · 121s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 270 252 228 204 183 165 151 140 131 125 120 116 114 112 110 109 108 107 107 107; arrives 528 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -170 -155 -133 -111 -90 -73 -59 -41 -17 8 29 48 62 74 82 89 94 98 100 102 104 105 106 107; arrives 528 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 7 · exit=0 · 107s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 263 236 210 187 168 153 141 132 125 120 117 114 112 111 109 108 107 107 107; arrives 512 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -170 -155 -133 -111 -90 -73 -59 -41 -17 8 29 48 62 74 82 89 94 98 100 102 104 105 106 107; arrives 528 ms, shrinks 672 ms
new card before and after the collapse of the old one: 108 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 8 · exit=0 · 122s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 263 236 210 187 168 153 141 132 125 120 117 114 112 111 109 108 107 107 107; arrives 512 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -42 -18 7 29 47 62 74 82 89 94 98 100 102 104 105 106 107; arrives 512 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 9 · exit=0 · 106s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 270 252 228 204 183 165 151 140 131 125 120 116 114 112 110 109 108 107 107 107; arrives 528 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -50 -34 -11 12 33 50 64 75 83 90 94 98 100 102 104 105 106 107; arrives 528 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>

<details>
<summary>Прогон 10 · exit=0 · 122s</summary>

```text
right: place 418 399 359 313 270 233 203 179 160 146 135 128 122 118 115 112 111 110 109 108 107 107 107; arrives 352 ms, shrinks 480 ms
left: place -17 -9 7 25 42 57 69 78 86 91 96 99 101 103 104 105 106 107; arrives 320 ms, shrinks 480 ms
last card: place 795 795 795; arrives 0 ms, shrinks 480 ms
left near the end of ten: place -12 -5 11 28 45 59 70 80 87 92 96 99 101 103 104 105 106 107 122 138 150 158 165 169 172 174 175; arrives 656 ms, shrinks 480 ms
three rights: place 666 647 607 561 518 481 451 419 385 352 325 302 284 263 236 210 187 168 153 141 132 125 120 117 114 112 111 109 108 107 107 107; arrives 512 ms, shrinks 672 ms
three lefts: place -265 -257 -241 -223 -206 -191 -179 -162 -139 -115 -93 -76 -61 -42 -18 7 29 47 62 74 82 89 94 98 100 102 104 105 106 107; arrives 512 ms, shrinks 672 ms
new card before and after the collapse of the old one: 107 -> 107
plasma row in Chromium: ok
```

</details>
