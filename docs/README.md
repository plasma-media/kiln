# Документация Kiln

> **Обновлено:** 2026-12-21. Перенесено из Plasma (`plasma-tv` @ `fa2414ba`); нормативные решения — [decisions.md](decisions.md).

| Документ | Что |
| --- | --- |
| [guide/README.md](guide/README.md), [llms.txt](../llms.txt) | Документация для авторов экранов (английский): руководство и справочники; вход для LLM |
| [decisions.md](decisions.md) | Решения владельца по Kiln |
| [architecture.md](architecture.md) | Архитектура Kiln v2 по решениям владельца от 2026-12-21, на согласовании |
| [Сборка Kiln](dev/build.md) | Workspace, CLI, подключение Gradle и Vite |
| [Проверка в редакторе](dev/lint.md) | oxlint, oxfmt, Stylelint: подключение и что видит только сборка |
| [Платформа, режим ТВ и класс окна](dev/platform.md) | `usePlatform`, `useTvMode`, `useWindowClass`, `setTvMode`, `--platform` |
| [Каталог JS-встроенных функций](dev/js-catalog.md) | Граница KLOG0023: что понижается одинаково на обеих целях, что отклоняется |
| [Расхождения CSS и Compose](dev/compose-differences.md) | Спорные места: что решили, почему, когда пересмотреть |
| [Контракты CSS и фокуса](../spec/README.md) | Каталог, токены, диагностика и машиночитаемые сценарии |
| [research/tsx-ui-compiler-2026-12.md](research/tsx-ui-compiler-2026-12.md) | Главное исследование: диалект TS, порт ядра, генерация Compose/DOM, проверки, Q1–Q6 |
| [research/css-catalog-2026-12.md](research/css-catalog-2026-12.md) | Каталог CSS по макетам и отраслевым данным, поправки первого среза в архитектуре |
| [research/kiln-practice-2026-12.md](research/kiln-practice-2026-12.md) | Практика UI-компиляторов и рантаймов, проба tsrs/Oxc, варианты архитектуры |
| [research/routes-2026-12.md](research/routes-2026-12.md) | Единые маршруты Compose и веба: инвентарь Plasma и варианты для обсуждения |
| [research/syntax-2026-12.md](research/syntax-2026-12.md) | Solid 2.0, варианты синтаксиса Kiln и пример главной Plasma для обсуждения |
| [research/data-layer-2026-12.md](research/data-layer-2026-12.md) | Логика UI и запросов, граница с модулями Plasma, профиль TS→Kotlin и варианты слоя данных |
| [research/multiplatform-2026-12.md](research/multiplatform-2026-12.md) | Платформы и стеки: почему единая кодовая база UI и почему не RN/Flutter/WebView |
| [research/ui-runtime-overhead-2026-12.md](research/ui-runtime-overhead-2026-12.md) | Накладные расходы рантаймов UI |
| [research/font-2026-12.md](research/font-2026-12.md) | Сравнение шрифтов для общего рендеринга Kiln; [образцы](research/font-specimens/index.html) |
| [evidence/ui-proto/TV-RUN.md](evidence/ui-proto/TV-RUN.md) | Замеры на Google TV, 4K HDR: Compose / Web / Flutter / NTV / nsh |
| [evidence/ui-proto/CONTRACT.md](evidence/ui-proto/CONTRACT.md) | Контракт прототипов и метрики замера (харнесс `experiments/ui-proto` в plasma-tv) |
| [evidence/tsx-spike/README.md](evidence/tsx-spike/README.md) | Итог PoC 199e/199f: TSX → Compose (diff 0) и → DOM |
| [../poc/tsx-ui-compiler](../poc/tsx-ui-compiler) | Код PoC (Qwen, 2026-12-19), только как опыт |
| [design/plasma-design-system.md](design/plasma-design-system.md) | Снимок дизайн-системы Plasma (v2 фокус в §6/§6.2); нормативный оригинал — plasma-tv `docs/design/18-design-system.md` |
| [design/plasma-Tokens.kt](design/plasma-Tokens.kt) | Снимок токенов Compose Plasma |
| [design/plasma-ds-v2-review.md](design/plasma-ds-v2-review.md) | Итог DS v2 (K2/C1/A3); 120 макетов v2 — plasma-tv `docs/design/design/screens/` |
| [agents/model-policy.md](agents/model-policy.md) | Уровни моделей, effort, эскалация, ревью по риску |
| [agents/prompts/executor.md](agents/prompts/executor.md), [reviewer.md](agents/prompts/reviewer.md) | Промпты исполнителя и ревьюера (§7 — пограничные кейсы) |
| [agents/doc-rules.md](agents/doc-rules.md) | Правила документов |

Макеты экранов Plasma (HTML, 134 файла) и проверка фокуса `tools/check-focus-rules.py` остаются в plasma-tv (`docs/design/design/screens/`).

## С чего начать

1. Сверить решения владельца и [план v2](architecture.md#12-план-работ). Функционал и синтаксис согласованы (решения 2026-12-21).
2. Зафиксировать контракты фокуса и CSS. Макеты главной для телефона, раскладушки/планшета и ТВ делаются и утверждаются в репозитории Plasma; Kiln сверяет их с каталогом.
3. Собрать каркас на tsrs/Oxc, затем CSS-движок и фокус, переводы и маршрутизатор, компилятор логики, слой запросов и мост ядра.
4. Проверить эмиттеры Compose и Solid на общих сценариях. Перенести главную и измерить паритет с ручным Compose по [бюджетам](architecture.md#9-проверки-и-бюджеты).
