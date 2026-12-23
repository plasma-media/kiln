# Данные в логике Kiln

> **Цель:** описать переносимый API HTTP, кеша запросов и команд ядра.
> **Статус:** действует
> **Обновлено:** 2026-12-23 · **Решения:** 2026-12-21, 2026-12-22, 2026-12-23
> **Связанные:** [профиль логики](logic.md), [решения](../decisions.md), [проверки KILN-07](../reviews/KILN-07.md)

Подключите типы пакета `@plasma-media/kiln` (включают `fetch`, `invoke`, `QueryClient` и все примитивы UI). Вызовы из `@plasma-media/kiln` компилятор связывает с рантаймом своей цели. Такой проект собирает [тест CLI](../../cli/test/logic-cli.test.ts).

## HTTP

```ts
import { fetch, jsonEncode } from "@plasma-media/kiln";

type Filters = { genre: string };
type Row = { title: string };

export async function catalog(url: string): Promise<string> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: jsonEncode<Filters>({ genre: "adventure" }),
  });
  if (!response.ok) return "HTTP " + String(response.status);

  const decoded = await response.json<Row>();
  return decoded.ok ? decoded.value.title : decoded.error;
}
```

Переносимый URL абсолютный, с `http:` или `https:`. `headers` принимает словарь строк, `body` — строку; опции `init` допускают и объектный литерал, и структурно совместимую переменную с полями `method`/`headers`/`body`. Имена заголовков ответа регистронезависимы, доступны только `headers.get(name)` и `headers.has(name)` (остальные методы DOM `Headers` отклоняются с `KLOG0020`). `text()` и `json<T>()` используют одно чтение UTF-8. `json<T>()` возвращает тот же tagged `JsonResult<T>`, что и `jsonDecode<T>`. Ответы вне диапазона 2xx сохраняют код и тело, сетевые ошибки отклоняют операцию.

Обе цели буферизуют тело до возврата из `fetch`. Браузер применяет свои правила CORS, cookies и redirect. Android использует OkHttp без хранилища cookies. Для приложения Android действуют его разрешение `INTERNET` и политика cleartext. Опции `signal`, `credentials`, `mode`, `redirect`, `FormData`, потоки и бинарные тела вне профиля (`KLOG0020`). Отмена владельца передаётся браузерному `fetch` и OkHttp. Ожидание заголовков отменяет `executeAsync`, чтение тела отменяет вызов и освобождает ответ.

## Запросы

```ts
import { QueryClient, queryOptions, mutationOptions } from "@plasma-media/kiln";

const data = new QueryClient();

export async function updateHistory(episode: string): Promise<string> {
  const operation = mutationOptions<string, string>({
    mutationFn: async value => value,
    onSuccess: async saved => {
      data.setQueryData(["history", "continue-watching"], saved);
      await data.invalidateQueries({ queryKey: ["catalog"] });
    },
  });
  return await data.executeMutation(operation, episode);
}

export async function loadRow(url: string, page: number): Promise<string> {
  return await data.fetchQuery(queryOptions({
    queryKey: ["catalog", "trending", page],
    staleTime: 60000,
    queryFn: async () => (await fetch(url)).text(),
  }));
}
```

`useQuery`, `useInfiniteQuery` и `useQueryClient()` (в компоненте или хуке) работают с одним клиентом на приложение; полученным клиентом пользуются в обработчиках: `invalidateQueries`, `setQueryData`, `getQueryData`, `fetchQuery`, `prefetchQuery`. Клиент хоста (`LocalKilnQueryClient`, `setKilnQueryClient`) важнее общего. `close()` общего клиента удаляет только ключи, которые никто не читает, и клиент остаётся рабочим: им никто не владеет. Свой клиент (`new QueryClient()`) принадлежит тому, кто его создал, и закрывается через `close()`. Ключ — массив строк, чисел, булевых значений и `null`. Включайте в ключ параметры запроса, локаль и версию профиля, если они влияют на ответ. Параллельные читатели одного ключа делят загрузку. `invalidateQueries({ queryKey })` сопоставляет префикс, `exact: true` включает точное совпадение. Без фильтра инвалидируются все ключи. Активные разрешённые наблюдатели запускают обновление, неактивные ключи перечитываются при следующем запросе.

`fetchQuery` возвращает данные или бросает исключение. `prefetchQuery` выполняет ту же загрузку с записью ошибки в состояние кеша. `getQueryData<T>` возвращает значение или `null`, `setQueryData` записывает значение. `enabled: false` отключает автоматический запрос наблюдателя. Явный `fetchQuery` выполняется и при этом значении. `staleTime`, `gcTime` и `retryDelay` задаются в миллисекундах, `retry` — число повторов. У императивного запроса по умолчанию нет повторов. Compose-наблюдатель повторяет до трёх раз с увеличивающейся задержкой.

`infiniteQueryOptions` принимает `initialPageParam`, `queryFn({ pageParam })` и `getNextPageParam(lastPage, pages, lastPageParam, pageParams)`. `null` завершает пагинацию. `fetchInfiniteQuery` и `prefetchInfiniteQuery` заполняют кеш, `fetchNextPage` добавляет страницу; результат содержит `pages` и `pageParams`. При ошибке загрузки следующей страницы кеш сохраняет полученные страницы.

На вебе используется `@tanstack/solid-query` v5. На Android Soil `QueryCache` хранит неактивные значения с TTL (порог Soil округлён вверх до ≥ 1 с, а точное миллисекундное истечение `gcTime` проверяет адаптер по монотонным часам), а адаптер управляет подписчиками и текущей загрузкой по ключу. Ошибочное состояние (`status == "error"`) считается устаревшим и перезагружается даже при `staleTime > 0`, а `invalidateQueries` во время refetch наблюдателя переподключает ожидающий `fetchQuery` к новому запросу без `CancellationException`. Compose-рантайм экспортирует `rememberQueryClient(idleCapacity = 256)`, `rememberQuery(client, options)` и `rememberInfiniteQuery(client, options)`. Начальное состояние `rememberQuery`/`rememberInfiniteQuery` берётся синхронно из снимка кеша (`peekState`), без кадра `pending` для уже кешированных данных. Уход из композиции снимает подписку. Последний владелец отменяет незавершённую загрузку. Без клиента хоста все экраны берут `kilnApplicationQueryClient(context)`: он живёт с процессом, держит только ответы (не Activity: загрузчики снимаются вместе с наблюдателями), неактивные записи уходят по `gcTime` и давлению памяти. `rememberQueryClient` различает уровни давления памяти в `onTrimMemory`: при `TRIM_MEMORY_UI_HIDDEN` и умеренных уровнях вытесняются только истёкшие неактивные записи (`trimMemory(critical = false)`), а при `TRIM_MEMORY_RUNNING_CRITICAL`, `TRIM_MEMORY_COMPLETE` и `onLowMemory` очищается весь неактивный кеш (`trimMemory(critical = true)`); активные наблюдаемые записи не сбрасываются. Для клиента приложения вызывайте `trimMemory(critical = ...)` из обработки того же события.

Профиль ограничивает ключи плоским массивом и принимает прямое значение для `setQueryData`. В этом срезе нет persistence, автоматической перезагрузки по восстановлению сети или фокуса на Android, селекторов, optimistic updates и обратной пагинации. Ёмкость неактивного кеша на Android настраивается параметром `idleCapacity` (по умолчанию `256` записей — запас для Главной ТВ Plasma: 15 рядов каталога TMDB + 4 локальных ряда с пагинацией и открытыми карточками/фильтрами без молчаливого вытеснения). У Solid Query v5 свой peer Solid 1.9.21, у экранов Kiln — Solid 2. Плагин Kiln сохраняет разрешение этих зависимостей по месту импорта.

## Команды ядра

```ts
import { invoke } from "@plasma-media/kiln";

type Args = { row: string };
type Value = { count: number };
type DomainError = { code: string };

export async function rowCount(row: string): Promise<string> {
  const reply = await invoke<Args, Value, DomainError>("catalog.rows", { row });
  switch (reply.tag) {
    case "ok": return String(reply.value.count);
    case "error": return reply.error.code;
    case "bridge-error": return reply.error.code;
  }
}
```

Три типа передаются явно и проверяются на совместимость с типизированным JSON-профилем. Kotlin-приложение регистрирует `suspend`-обработчик через `KilnCommands.register(command, handler)`, веб-хост — через `registerKilnCommand(command, handler)`. Регистрация возвращает средство снятия обработчика. Kotlin принимает и возвращает `KilnJsonValue` внутри tagged результата. Веб-обработчик принимает данные и `AbortSignal`, возвращает `{ tag: "ok", value }` или `{ tag: "error", error }`.

Вариант `bridge-error` содержит `{ code, message }`, например `unsupported` для отсутствующей команды, `invalid_result` для несовместимого ответа и `handler_failed` для исключения обработчика. Отмена прерывает ожидание отдельно от результата команды. Kotlin использует отмену корутины, браузер передаёт сигнал и отбрасывает ответ, который пришёл после ухода владельца. JSON-граница оставляет транспорт приложению и подходит для будущего JNI. Типизированные обёртки составляет ядро приложения.

## Открытые вопросы

Нет.
