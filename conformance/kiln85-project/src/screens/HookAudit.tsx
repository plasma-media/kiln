import {
  Errored, For, Loading, Show, VirtualList, createEffect, createMemo, createSignal,
  untrack, useQuery, useQueryClient, useTranslation, type Accessor, type UiQueryResult,
} from "@plasma-media/kiln";
import { mark, rootMode } from "../state/audit85";
import {
  allowErrorRecovery, bumpArriveGeneration, currentArriveGeneration,
  nextSharedLoad, shouldErrorFail,
} from "../state/hookAudit";
import s from "./Audit.module.css";

function StableSibling(props: { tag: string }) {
  return <span>{mark(props.tag) + String("stable")}</span>;
}

function QueryDataCard(props: { query: Accessor<UiQueryResult<string>> }) {
  return <span id="arrive-value">{mark("query.arrive.card") + (props.query().data ?? String("pending"))}</span>;
}

function QueryMemoCard(props: { value: Accessor<string> }) {
  return <span id="arrive-memo">{props.value()}</span>;
}

function KeyedQueryPane(props: { id: string }) {
  const query = useQuery<string>({
    queryKey: ["audit87-keyed", props.id],
    staleTime: 60000,
    queryFn: async () => "loaded-" + props.id,
  });
  const data = createMemo(() => query().data ?? "pending");
  return <span id="keyed-value">{mark("query.keyed.read") + data()}</span>;
}

export function QueryAudit() {
  const [selected, setSelected] = createSignal("alpha");
  const client = useQueryClient();
  const arriveQuery = useQuery<string>({
    queryKey: ["audit87-arrive"],
    staleTime: 60000,
    queryFn: async () => "v" + String(currentArriveGeneration()),
  });
  const arriveMemo = createMemo(() => {
    mark("query.arrive.memo");
    return arriveQuery().data ?? "none";
  });
  createEffect(() => arriveQuery().data, value => {
    if (value !== null) mark("query.arrive.effect." + value);
  });

  return <div id="query-audit" class={[s.column, { [s.on]: rootMode() && selected() === "beta" }]}>
    <button id="arrive" class={s.small} onClick={() => {
      bumpArriveGeneration();
      client.setQueryData(["audit87-arrive"], "v" + String(currentArriveGeneration()));
    }} />
    <button id="switch-key" class={s.small} onClick={() => setSelected("beta")} />
    <StableSibling tag="query.sibling" />
    <QueryDataCard query={arriveQuery} />
    <QueryMemoCard value={arriveMemo} />
    <Show when={selected()} keyed>{id => <KeyedQueryPane id={id} />}</Show>
  </div>;
}

function TranslatedText(props: { id: string; tag: string; renderTitle: () => string }) {
  return <span id={props.id}>{mark(props.tag) + props.renderTitle()}</span>;
}

function TranslatedListCard(props: { list: string; id: string; renderTitle: () => string }) {
  return <div class={s.item}>
    <span>{mark("lang." + props.list + ".static." + props.id) + props.id}</span>
    <TranslatedText id={"lang-" + props.list + "-" + props.id} tag={"lang." + props.list + ".tr." + props.id} renderTitle={props.renderTitle} />
  </div>;
}

function TranslatedBadge(props: { badge: Accessor<string> }) {
  return <span id="lang-badge">{props.badge()}</span>;
}

function TranslatedControls(props: { aria: () => string; hint: () => string }) {
  return <div class={s.bar}>
    <button id="lang-aria" class={s.small} aria-label={props.aria()} />
    <input id="lang-input" value="" placeholder={props.hint()} onInput={() => {}} />
  </div>;
}

export function LanguageListAudit() {
  const [rows] = createSignal(["a", "b", "c"]);
  const { t } = useTranslation("audit");
  const { t: tExtra } = useTranslation("extra");
  const badge = createMemo(() => {
    mark("lang.memo");
    return tExtra("items", { count: 2 });
  });
  createEffect(() => t("title", { id: "ef" }), value => {
    mark("lang.effect." + value);
  });

  return <div id="lang-list-ready" class={s.column}>
    <StableSibling tag="lang.sibling" />
    <TranslatedBadge badge={badge} />
    <TranslatedControls aria={() => t("title", { id: "aria" })} hint={() => tExtra("hint", { kind: "id" })} />
    <div class={s.column}>
      <For each={rows()} keyed={(item: string) => item}>
        {item => <TranslatedListCard list="for" id={item()} renderTitle={() => t("title", { id: item() })} />}
      </For>
    </div>
    <VirtualList id="lang-virtual" class={s.list} items={rows()} itemSize={32} overscan={0} keyed={(item: string) => item}>
      {item => <TranslatedListCard list="virtual" id={item()} renderTitle={() => t("title", { id: item() })} />}
    </VirtualList>
  </div>;
}

function PropQueryChild(props: { id: string; active: boolean }) {
  const direct = useQuery<string>({
    queryKey: ["audit87-prop-direct", props.id],
    staleTime: 60000,
    queryFn: async () => "d:" + untrack(() => props.id),
  });
  const untracked = useQuery<string>({
    queryKey: ["audit87-prop-untrack", untrack(() => props.id)],
    staleTime: 60000,
    queryFn: async () => "u:" + untrack(() => props.id),
  });
  const summary = () => (direct().data ?? "") + "|" + (untracked().data ?? "") + "|" + props.id;
  return <div class={[s.column, { [s.on]: props.active }]}>
    <span id="prop-query-value">{summary()}</span>
  </div>;
}

export function PropQueryAudit() {
  const [id, setId] = createSignal("first");
  const [active, setActive] = createSignal(false);
  return <div class={s.column}>
    <button id="change-prop" class={s.small} onClick={() => { setId("second"); setActive(true); }} />
    <PropQueryChild id={id()} active={active()} />
  </div>;
}

function useCustomAuditLabel() {
  const { t } = useTranslation("audit");
  const { t: tExtra } = useTranslation("extra");
  return {
    title: (id: string) => t("title", { id }),
    items: (count: number) => tExtra("items", { count }),
  };
}

function PropTranslator(props: { label: () => string }) {
  return <span id="beh-prop-tr">{props.label()}</span>;
}

function SharedPeer(props: { id: string }) {
  const shared = useQuery<string>({
    queryKey: ["audit87-shared"],
    staleTime: 60000,
    queryFn: async () => "shared-" + String(nextSharedLoad()),
  });
  return <span id={props.id}>{shared().data ?? String("loading")}</span>;
}

export function HookBehaviorAudit() {
  const { t } = useTranslation("audit");
  const { t: tExtra } = useTranslation("extra");
  const custom = useCustomAuditLabel();
  const client = useQueryClient();
  const [handlerText, setHandlerText] = createSignal("");
  const [effectText, setEffectText] = createSignal("");
  const [untrackedText, setUntrackedText] = createSignal("");
  const [pluralCount, setPluralCount] = createSignal(0);

  const memoText = createMemo(() => t("title", { id: "m" }) + "/" + custom.items(pluralCount()));
  createEffect(() => t("title", { id: "e" }), value => { setEffectText(value); });

  const failing = useQuery<string>({
    queryKey: ["audit87-err"],
    retry: 0,
    queryFn: async () => {
      if (shouldErrorFail()) throw new Error("boom87");
      return "recovered";
    },
  });

  const keepQuery = useQuery<string>({
    queryKey: ["audit87-keep"],
    staleTime: 60000,
    queryFn: async () => "keep-" + String(currentArriveGeneration()),
  });

  return <div id="beh-ready" class={s.column}>
    <span id="beh-memo">{memoText()}</span>
    <span id="beh-effect">{effectText()}</span>
    <span id="beh-handler">{handlerText()}</span>
    <span id="beh-custom">{custom.title("c")}</span>
    <PropTranslator label={() => t("title", { id: "p" })} />
    <span id="beh-untracked">{untrackedText()}</span>
    <button id="beh-aria" class={s.small} aria-label={t("title", { id: "a" })} onClick={() => setHandlerText(t("title", { id: "h" }))} />
    <input id="beh-input" value="" placeholder={tExtra("hint", { kind: "name" })} onInput={() => {}} />
    <button id="beh-plural-1" class={s.small} onClick={() => setPluralCount(1)} />
    <button id="beh-plural-2" class={s.small} onClick={() => setPluralCount(2)} />
    <button id="beh-plural-5" class={s.small} onClick={() => setPluralCount(5)} />
    <button id="beh-untrack-read" class={s.small} onClick={() => setUntrackedText(untrack(() => keepQuery().data ?? "none"))} />
    <button id="beh-invalidate" class={s.small} onClick={() => {
      bumpArriveGeneration();
      client.invalidateQueries({ queryKey: ["audit87-keep"] });
    }} />
    <SharedPeer id="beh-peer-1" />
    <SharedPeer id="beh-peer-2" />
    <Loading when={keepQuery().isLoading} keepPrevious={true} fallback={<span id="beh-keep-loading">{String("loading")}</span>}>
      <span id="beh-keep-data">{keepQuery().data ?? ""}</span>
    </Loading>
    <Errored error={failing().error} onReset={() => { allowErrorRecovery(); failing().refetch(); }}
      fallback={(err, reset) => <div class={s.bar}>
        <span id="beh-err-msg">{err}</span>
        <button id="beh-err-reset" class={s.small} onClick={() => reset()} />
      </div>}>
      <span id="beh-err-ok">{failing().data ?? String("loading")}</span>
    </Errored>
  </div>;
}
