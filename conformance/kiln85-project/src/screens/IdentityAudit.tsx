import {
  For, VirtualList, createContext, createMemo, createSignal, merge, omit, useBackHandler, useContext,
  useGoBack, useInfiniteQuery, useKeyHandler, useNavigate, usePlatform, useQuery, useQueryClient,
  useRouteContext, useRouteParams, useSearch, useTranslation, useTvMode, useWindowClass, type Children, type ElementRef,
} from "@plasma-media/kiln";
import { mark, moduleValue, rootMode } from "../state/audit85";
import s from "./Audit.module.css";

const Label85 = createContext({ label: "default" });

function useAuditFunction() {
  const [value] = createSignal("fn");
  return () => value();
}

function useAuditObject() {
  const [value] = createSignal("obj");
  return { value };
}

function Witness(props: { kind: string; value?: () => string; action?: () => void }) {
  return <div class={s.tile}>
    <span>{mark("identity." + props.kind) + (props.value?.() ?? "")}</span>
    <button class={s.small} onClick={() => props.action?.()} />
  </div>;
}

function ContextWitness(props: { kind: string }) {
  const current = useContext(Label85);
  return <span>{mark("identity." + props.kind) + current.label}</span>;
}

function RowCount(props: { count: number }) {
  return <span id="row-count">{mark("identity.count") + String(props.count)}</span>;
}

function PassLast(props: { value: string; children?: Children }) {
  return <div class={s.column}><span>{mark("identity.pass") + props.value}</span>{props.children}</div>;
}

function PassFirst(props: { value?: string; children?: Children }) {
  const filtered = omit(props, "children");
  const withDefault = merge({ value: "default" }, filtered);
  return <PassLast value={withDefault.value}>{props.children}</PassLast>;
}

export function IdentityAudit() {
  mark("identity.setup");
  const [rows, setRows] = createSignal(["a", "b", "c"]);
  const [label, setLabel] = createSignal("context");
  const { t } = useTranslation("audit");
  const query = useQuery({ queryKey: ["audit85"], enabled: false, queryFn: async () => "ready" });
  const pages = useInfiniteQuery({
    queryKey: ["audit85-pages"], enabled: false, initialPageParam: 0,
    queryFn: async (page: number) => "page " + String(page), getNextPageParam: (): number | null => null,
  });
  const route = useRouteContext();
  const params = useRouteParams();
  const search = useSearch<{ from?: string }>();
  const navigate = useNavigate();
  const back = useGoBack();
  const client = useQueryClient();
  const platform = usePlatform();
  const tv = useTvMode();
  const windowClass = useWindowClass();
  const labelMemo = createMemo(() => ({ label: label() }));
  const customFunction = useAuditFunction();
  const customObject = useAuditObject();
  useBackHandler(() => mark("identity.back-handler") !== "");
  useKeyHandler(() => mark("identity.key-handler") !== "");
  const object = { label: "object" };
  const array = ["array"];
  let local = "let";
  local = local + "!";
  const one = () => object.label;
  const two = () => one();
  const three = () => two();
  const fromSignal = () => String(moduleValue());
  const fromTranslation = () => t("title", { id: "i" });
  const fromQuery = () => query().status;
  const fromLet = () => local;
  const ref = (_element: ElementRef) => { mark("identity.ref"); };

  return <div id="identity" class={[s.column, { [s.on]: rootMode() && mark("identity.root-class") === "" && (rows().length > 3 || label() === "changed") }]}>
    <button id="append" class={s.small} onClick={() => setRows([...rows(), "d"])} />
    <button id="label" class={s.small} onClick={() => setLabel("changed")} />
    <button id="results" class={s.small} onClick={() => {
      mark("identity.result.query." + String(query() === query()));
      mark("identity.result.refetch." + String(query().refetch === query().refetch));
      mark("identity.result.infinite." + String(pages() === pages()));
      mark("identity.result.fetch-next." + String(pages().fetchNextPage === pages().fetchNextPage));
      mark("identity.result.params." + String(params() === params()));
      mark("identity.result.search." + String(search() === search()));
    }} />
    <RowCount count={rows().length} />
    <For each={rows()} keyed={(item: string) => item}>{item => <div class={s.bar}>
      <Witness kind="control" value={() => item()} />
      <Witness kind="translation" value={() => item() + fromTranslation()} />
      <Witness kind="query" value={() => item() + fromQuery()} />
      <Witness kind="query-refetch" action={() => { item(); query().refetch(); }} />
      <Witness kind="infinite-query" value={() => item() + pages().status} />
      <Witness kind="route-context" value={() => item() + (route.focusKey() ?? "")} />
      <Witness kind="route-params" value={() => item() + (params().id ?? "")} />
      <Witness kind="search" value={() => item() + (search().from ?? "")} />
      <Witness kind="navigate" action={() => navigate({ to: "/", search: { from: item() } })} />
      <Witness kind="go-back" action={() => { item(); back(); }} />
      <Witness kind="query-client" action={() => client.invalidateQueries({ queryKey: [item()] })} />
      <Witness kind="platform" value={() => item() + platform} />
      <Witness kind="tv-mode" value={() => item() + String(tv())} />
      <Witness kind="window-class" value={() => item() + windowClass()} />
      <Witness kind="custom-function" value={() => item() + customFunction()} />
      <Witness kind="custom-object" value={() => item() + customObject.value()} />
      <Witness kind="object" value={() => item() + object.label} />
      <Witness kind="array" value={() => item() + array.join("")} />
      <Witness kind="chain" value={() => item() + three()} />
      <Witness kind="module-signal" value={() => item() + fromSignal()} />
      <Witness kind="let" value={() => item() + fromLet()} />
      <Label85 value={{ label: label() }}><ContextWitness kind="context-literal" /></Label85>
      <Label85 value={labelMemo()}><ContextWitness kind="context-memo" /></Label85>
      <PassFirst value={item()}><span>{mark("identity.slot") + item()}</span></PassFirst>
      <button class={s.small} ref={ref} />
    </div>}</For>
    <VirtualList id="identity-list" class={s.strip} direction="horizontal" items={rows()} itemSize={64}
      keyed={value => mark("identity.keyed") + value}
      onVisibleKeys={keys => { mark("identity.visible." + keys.join("-")); }}>
      {item => <Witness kind="virtual-translation" value={() => item() + fromTranslation()} />}
    </VirtualList>
  </div>;
}
