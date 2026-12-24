# Сдача KILN-28: документация для людей и LLM

## Приёмка

| Пункт | Состояние |
| --- | --- |
| `docs/guide/`: первый экран, раскладка, фокус, списки, движение, данные, маршруты, скорость, редактор | сделано, `docs/guide/README.md` |
| Справочник по возможностям | сделано: 14 файлов `docs/guide/reference/`, они же для LLM |
| `llms.txt`, цель ≤ 2 000 токенов; справочники ≤ 3 000 | сделано, оценка ниже |
| Таблицы из каталогов и `core/api`, тест на расхождение | `tools/docs.mjs`, `cli/test/docs.test.ts` |
| Примеры компилируются на обеих целях, «так нельзя» даёт код | тот же тест |
| README, старые документы | README переписан; `docs/dev/ui.md`, `lint.md`, `i18n.md` сокращены там, где справочник их заменяет |
| Английские тексты | `deferredEn`/`rejectedEn` в каталоге CSS, сообщения линтера и `cssSupport` |
| Проверка пользы моделью | сделана оркестратором; найденные дефекты исправлены в раунде 2 |

Справочник один на людей и LLM: второй комплект расходился бы с первым.

Описания атрибутов и значения по умолчанию (их нет в типах) записаны в `tools/docs.mjs`, советы «что делать» по кодам — в `tools/docs-fixes.json`. Новый атрибут или код без записи роняет тест.

## Практика `llms.txt`

Посмотрены 2026-12-24: <https://llmstxt.org/> (H1, цитата-резюме, разделы H2 со ссылками и пометками), Svelte <https://svelte.dev/llms.txt> (короткий указатель, около 2 100 знаков, полные наборы отдельно), Solid <https://docs.solidjs.com/llms.txt> (большой указатель, около 65 000 знаков, страница на тему и на код), Hono <https://hono.dev/llms.txt> (раздел `Optional`).

Взято: формат H1 + цитата + списки ссылок с пометками; короткий вход как у Svelte; деление по темам; раздел `Optional`. Добавлено своё: правила отличия от React и HTML, один проверяемый пример, таблица частых ошибок. Полный склеенный файл не делался: каждый справочник читается отдельно.

## Токены

Токенизатора в зависимостях нет, поэтому это **оценка**: знаки / 3,6. Тест держит пределы по той же оценке.

| Файл | Знаков | ≈ токенов |
| --- | --- | --- |
| `llms.txt` | 4818 | 1339 |
| `docs/guide/reference/control-flow.md` | 4479 | 1245 |
| `docs/guide/reference/css.md` | 7057 | 1961 |
| `docs/guide/reference/data.md` | 7218 | 2005 |
| `docs/guide/reference/elements.md` | 5517 | 1533 |
| `docs/guide/reference/errors.md` | 1821 | 506 |
| `docs/guide/reference/focus.md` | 5316 | 1477 |
| `docs/guide/reference/js.md` | 2551 | 709 |
| `docs/guide/reference/layout.md` | 4286 | 1191 |
| `docs/guide/reference/lists.md` | 4068 | 1130 |
| `docs/guide/reference/logic.md` | 5504 | 1529 |
| `docs/guide/reference/platform.md` | 2151 | 598 |
| `docs/guide/reference/routes.md` | 5458 | 1517 |
| `docs/guide/reference/state.md` | 3423 | 951 |
| `docs/guide/reference/styling.md` | 6260 | 1739 |

## Найденные дефекты

Два дефекта первого раунда (`useQuery` без аргументов типа, `queryFn` без `async`) исправлены в раунде 2.

Исправлено: `cli/tsconfig.app.json` не включал `lib` ES2023, поэтому `toSorted`, `toReversed`, `findLast` из каталога JS не проходили проверку типов.

Пробел, записанный в документах: в вебе стрелки между группами фокуса работают только при `createDomFocus` в хосте; сгенерированный экран его не создаёт.

## Прогоны

- `node --test cli/test/docs.test.ts`: 42/42.
- Разово, не в тесте: Kotlin всех положительных примеров собран `compileDebugKotlin` (`BUILD SUCCESSFUL`); Vite собрал 32 проекта, 5 остальных — примеры с ожидаемой ошибкой.
- `K=$PWD bash .orchestration/checks.sh`: все шаги `exit=0`, кроме `plasma exit=1`: `lintVitalAnalyzeRelease`, `java.util.zip.ZipException: zip END header not found`. Отдельный повтор `./gradlew -p bench/ui-proto/kiln-plasma assembleRelease --no-daemon`: exit 0, 16 с. Похоже на гонку с параллельным `--rerun-tasks` того же модуля; причина не доказана.
- `checks.sh` переписывает `docs/evidence/kiln-08b/chromium-home.png`; изменение откатано.

## Мутации

| Мутация | Ловит |
| --- | --- |
| Изменена грамматика в каталоге CSS | `tables match the catalogs` |
| Новый экспорт в `core/api` | `every export … is in a reference file` |
| Новый атрибут `VirtualList`; новый атрибут тега; новый код диагностики; правка таблицы руками | `tables match the catalogs` |
| Пример ошибки перестал быть ошибочным | `… gives K126` |

## Не проверено

- Физические ТВ и эмулятор не использовались.
- Поведение в тексте (фокус, списки, движение, цифры 350/224 мс, предел 200–600 узлов) взято из кода рантаймов и `docs/dev/`, отдельно не перепроверялось.
- Команды редактора взяты из `docs/dev/lint.md`, заново не запускались.

## Проверка пользы: задание оркестратору

Модель получает только эти файлы (15): `llms.txt` и `docs/guide/reference/*.md` из таблицы выше. Без доступа к остальному репозиторию. Читает `llms.txt`, затем нужные по ссылкам; в ответе перечисляет прочитанные файлы.

Общая часть задания:

> You write screens for Kiln. Your only documentation is `llms.txt` and the files it links to. Read `llms.txt` first and only the files you need; list the files you read. For each task deliver complete files: `src/<Name>.tsx`, `src/<Name>.module.css`, any `src/*.ts`, and `strings/en/app.json`. One exported component per screen. Do not guess APIs.

1. > **Cards.** `Shelf.tsx`: a TV screen with a title and two horizontal rows of poster cards (image and name under it). Data comes in props: `rows: { id: string; title: string; cards: { id: string; name: string; image: string }[] }[]`. Remote navigation inside and between rows, visible focus, the first card focused on open. A line above the rows shows the name of the focused card.
2. > **Form.** `Profile.tsx`: fields "name" and "email", a "Save" button disabled while a field is empty or the email has no "@", an error text, and a confirmation dialog with "Confirm" and "Cancel". Saving calls a native command `profile.save` that returns the new id or an error.
3. > **List with loading.** `Movies.tsx`: a vertical virtual list loaded page by page from `https://example.org/movies?page=N` (`{ items: { id: string; title: string; year: number }[]; next: number | null }`). Skeleton while loading, error with retry, empty state, next page near the end.

Проверка каждого ответа (из корня репозитория, `<N>` — номер):

```sh
P=build/kiln28-eval/<N>
mkdir -p $P/node_modules/@plasma-media && ln -s "$PWD/cli" $P/node_modules/@plasma-media/kiln
echo '{"sourceRoot":"src","translations":{"root":"strings","locales":["en"]}}' > $P/kiln.config.json
echo '{"extends":"@plasma-media/kiln/tsconfig","include":["src"]}' > $P/tsconfig.json
# положить src/ и strings/ из ответа
node cli/bin/kiln.mjs check --config $P/kiln.config.json
node cli/bin/kiln.mjs build --config $P/kiln.config.json --target compose --out $P/out
```

Ссылка на `cli` вместо копии `fixtures/basic/node_modules`: в копии относительные ссылки на другой глубине не работают. `check` не заменяет сборку Kotlin из `$P/out/compose`. Записать: прочитанные файлы и их токены, собралось ли с первого раза, коды ошибок.

## Раунд 2: проверка пользы

Локальная модель Qwen4-35B-A3B, только `llms.txt` и справочники, по одному прогону на задание, без компилятора.

| Задание | Kiln, обе цели | Kotlin до исправлений | После |
| --- | --- | --- | --- |
| 1 карточки | ошибка: `KCSS0026` + 2 × `KCSS0020`, одна причина (прокрутка на `FocusGroup`) | после правки по тексту ошибки — `KCSS0019` | тот же ответ даёт `KCSS0026`, подсказка ведёт к рецепту |
| 2 форма | собралось с первого раза | не компилируется, `K401` | компилируется |
| 3 список | собралось с первого раза | собрался | компилируется |

Для задания 1 прочитаны `llms.txt` и 10 справочников; для 2 и 3 список не снят. 

Повторный прогон на исправленных документах (та же модель, по одному прогону, проверил оркестратор):

| Задание | Прочитано файлов | Kiln, обе цели | Kotlin |
| --- | --- | --- | --- |
| 1 карточки | 4 (было 11) | с первого раза | компилируется |
| 2 форма | 10 | `KFR0001`/`KI18N0007`: `Show when={x !== ""}` передаёт логическое значение | после правки двух условий компилируется |
| 3 список | 8 | `KFR0001`: параметр `VirtualList` подписан типом элемента | после снятия подписи компилируется |

В задании 3 есть и ошибка, которую сборка не видит: `const movies = f(query().pages)` в теле компонента читается один раз. Три правила добавлены в `llms.txt`; с ними модель не прогонялась.

### Исправления компилятора

| Дефект | Сейчас |
| --- | --- |
| Правила блока (`KCSS0026`, `KCSS0027`) молчали в проекте без единого CSS | работают всегда |
| Поле варианта объединения из другого файла (`outcome.id`) — `Unresolved reference` | приведение к классу варианта; проверены `.ts`, компонент, ранний `return`, `!outcome.ok`, строковый дискриминант с `if` и `switch` |
| Файл только с типами не попадал в Kotlin | попадает; модуль, получивший тип выводом, импортирует его явно |
| `onClick={onConfirm}` с именованной async-функцией — `Cannot infer type … 'signal'` | компилируется: локальная, верхнего уровня, из props и из хука, с `signal` и без |
| async-функция в `onInput`, `onSubmit`, синхронном prop — падение Gradle | ошибка Kiln `KLOG0022` |
| `useQuery({…})` без аргументов типа давал `Any?` | тип выводится; если нельзя — `KLOG0014` с подсказкой |
| функция или `queryFn`, отдающие промис без `await`, давали `Deferred<T>` | результат ожидается |
| `return` промиса внутри `try` в async-функции | `KLOG0017`: писать `return await` |

Заметные изменения вывода: в сборку теперь входят файлы только с типами, поэтому обновлены один golden (`Screen_Home.kt`, одна строка `import`) и список выходов в тесте удаления исходников (`cli.test.ts`). Функция и именованная стрелка, возвращающие промис без `async`, теперь `suspend`.

### Защита

`generateFixtureSources` компилирует все положительные примеры документов и проекты `fixtures/eval28` (экраны 2 и 3 из проверки пользы и пробы раунда 2). `cli/test/android-build.test.ts` — по тесту на дефект, все шесть падают без исправления; правило без CSS — в `tags.test.ts`. Шаг `androidapp`: было 30 с, стало 48 с.

### Осталось (не исправлено)

- Стрелка в компоненте, ссылающаяся на объявленную ниже (`const load = () => wait(); const wait = …`), проходит Kiln и падает в Kotlin: `Unresolved reference`.
- Файл с типами **и** кодом, импортируемый только через `import type`, в Kotlin не попадает (по коду, отдельно не собирал).
- Асинхронный `onSubmit` не поддержан: теперь это ошибка Kiln, отправка формы — через `<button onClick>`.

### Прогон

`K=$PWD bash .orchestration/checks.sh` на финальном коде: все 21 шаг `exit=0`. `docs/evidence` откатан.

## Версии и файлы

Node 26.15.0, pnpm 12.5.1, `tsrs` 7.1.0, Kotlin 2.4.21. Список файлов — `git diff --stat main`.
