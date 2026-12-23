# Платформа, режим ТВ и класс окна

> **Цель:** как общий экран различает платформу сборки, телевизор и размер окна.
> **Статус:** действует
> **Обновлено:** 2026-12-23 · **Решения:** 2026-12-23 (хук `usePlatform()`), 2026-12-21 (адаптивность), 2026-12-20 (один APK)
> **Связанные:** [решения](../decisions.md), [цели](targets.md), [архитектура](../architecture.md#размер-окна-токены-и-текст)

| Хук | Возвращает | Когда меняется |
| --- | --- | --- |
| `usePlatform()` | `"android"`, `"web"`, `"tizen"`, `"webos"` | никогда: постоянная сборки |
| `useTvMode()` | `Accessor<boolean>` | `setTvMode` |
| `useWindowClass()` | `Accessor<"compact" \| "medium" \| "expanded">`: до 600, 600–839, от 840 dp / CSS px | размер окна, складывание |
| `setTvMode(value)` | — | `null` возвращает определение по устройству |

Все четыре разрешены в компоненте; вне его — `KLOG0023`. Размеры и отступы задаёт `@media`, хуки — для разной структуры экрана.

```tsx
const platform = usePlatform();
const tv = useTvMode();
const size = useWindowClass();
return <Box>
  <Show when={platform === "tizen" || platform === "webos"}><ColorKeysHint /></Show>
  <Show when={tv()} fallback={<TouchBar />}><Rail /></Show>
  <Show when={size() !== "compact"}><Details /></Show>
</Box>;
```

## Ветки чужой платформы

Значение `usePlatform()` подставляется до проверок и печати (`core/target/platform.ts`), и условия, выведенные из него, исчезают: `<Show when>` и `fallback`, `<Switch>/<Match>`, тернарное выражение, `&&`, `||`, `!`, `===`, `!==`, `if`/`else`, `switch`, в том числе через `const isWeb = platform === "web"`. Возможности, которых нет у цели, в чужой ветке ошибкой не считаются.

Не сворачивается:

- условие, где слева от `&&`/`||` стоит сигнал: `flag() && platform === "web"` остаётся условием. Платформу пишите первой;
- значение из `createMemo`, `let`, пропа дочернего компонента и параметра функции;
- импорты, строки перевода и классы CSS мёртвой ветки остаются. Проверки CSS (свойства и раскладка `KCSS…`) видят обе ветки.

TypeScript сужает тип: после `if (platform === "android") return;` повторное сравнение с `"android"` — ошибка типов.

## Режим ТВ и класс окна

- Android: ТВ — `UiModeManager.currentModeType == UI_MODE_TYPE_TELEVISION` или признак `leanback`. Окно — тот же источник, что у `@media`.
- Веб: `tizen` и `webos` — ТВ, `web` — нет. Ширина — `matchMedia("(min-width: …)")`, поэтому 599,5px — ещё `compact`.
- `setTvMode` действует на всё приложение и между запусками не хранится. Сохранить выбор и восстановить его при старте — дело приложения.
- Читайте `tv()` и `size()` в разметке или в `createMemo`: тогда меняется только читающее место. Значение, прочитанное прямо в теле компонента (`const wide = size() !== "compact"`), на вебе не обновится, а на Android пересоберёт весь компонент — как с любым сигналом.
- Состояние компонентов при смене класса сохраняется, пока не сменилась ветка.

## Выбор платформы сборки

Платформы объявляет цель (`KilnTarget.platforms`, первая — по умолчанию): `compose` — `android`; `dom` — `web`, `tizen`, `webos`.

```sh
kiln build --config kiln.config.json --target dom --platform tizen --out build/tizen
```

Vite: `kiln({ config, platform: "tizen" })`. Gradle всегда передаёт `android`. `kiln check` проверяет каждую цель на всех её платформах.

## Открытые вопросы

Нет.
