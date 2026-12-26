# KILN-45: компонент маршрута с обязательными props — ошибка сборки

## Сделано

- `FileRouteConfig.component` отклоняет такой компонент в редакторе (`core/api/index.d.ts`).
- `KROUTE0004` (`core/parse/routes.ts`, обе цели): имя компонента, обязательные props, подсказка, позиция — свойство `component`. Дублирующая `TS2322` в сборке убирается: её текст не называет props.
- `children` не считается обязательным: на Android у него есть значение по умолчанию.
- Других мест вызова компонента без аргументов нет: у маршрута только `component`; error, not-found, pending, lazy и корневого экрана в `kiln.config.json` не существует. Вложенный маршрут родителя как layout не рисует.

## Найдено и исправлено рядом (были на `main` b1c0b03)

| Форма | Было | Стало |
| --- | --- | --- |
| `export default function Screen` как `component` | сборка 0, пустой экран на обеих целях | экран рисуется |
| тот же компонент тегом `<Home />` | Android: `Ui_default` не существует | `Ui_Screen` |
| `export { X as Y } from "./Screen"` в `.ts` | Android: неверный Kotlin (`fun Y(props: T): Element`) | кода у реэкспорта нет; веб без изменений |

## Проверки

- `cli/test/route-props.test.ts`: 13/13. Каждая ошибка на `compose` и `dom` с позицией; принятые формы — `fixtures/kiln45`.
- `fixtures/android-app`: `assembleDebug` — exit 0, Kotlin фикстуры `kiln45` компилируется.
- Снимок против `.orchestration/base45.json`: 471 запись, расхождений 0. Фикстур с этим дефектом не было.
- Мутации (каждая роняет тесты): исключение `children`; проверка `Optional`; снятие дубля `TS2322`; имя default в маршруте; имя default в JSX; флаг `component` реэкспорта; фильтр импорта в Compose; тип `component: unknown`.
- Полный `checks.sh` — итог в `worker_done`.

## Не проверено и вне объёма

- `undefined` необязательных props на устройстве и в браузере не запускался: веб рендерит `<Screen />` без props, в Kotlin стоит `= null`.
- Хука для чтения `search` в экранах нет (`useRouteParams()` отдаёт только `params`), поэтому подсказка называет только его.
- `component: W`, где `const W = hoc(X)` без JSX, отдельно не проверялся: по коду такой экран цели не найдут. Кандидат в отдельную задачу.
