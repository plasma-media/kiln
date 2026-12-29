import { For, Show, createSignal, useTranslation, type ElementRef } from "@plasma-media/kiln";
import s from "./Audit.module.css";

interface CardProps {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  detail: string;
  progress: number;
  wide: boolean;
  completed: boolean;
  fresh: boolean;
  dim?: boolean;
  tagged: boolean;
  highlighted: boolean;
  active: boolean;
  rating: string;
  kind: string;
  keyLabel: string;
  onPress: () => void;
  onChanged: (value: boolean) => void;
  handle: (element: ElementRef) => void;
}

function PriceCard(props: CardProps) {
  const { t } = useTranslation("audit");
  const badge = () => props.highlighted ? props.badge : props.kind;
  const headline = () => t("title", { id: props.title });
  const accessible = () => headline() + " " + props.keyLabel;
  return <button id={props.id} ref={props.handle} aria-label={accessible()}
    class={[s.price, { [s.priceWide]: props.wide, [s.priceDim]: props.dim ?? false }]}
    onClick={() => props.onPress()} onFocus={() => props.onChanged(true)} onBlur={() => props.onChanged(false)}>
    <div class={s.priceFace}>
      <span>{headline()}</span>
      <Show when={props.active}><span>{props.subtitle}</span></Show>
      <Show when={props.tagged}><span>{badge()}</span></Show>
      <Show when={props.fresh}><span>{props.detail}</span></Show>
      <Show when={props.rating !== ""}><span>{props.rating}</span></Show>
      <Show when={props.completed}><span>{props.kind}</span></Show>
      <Show when={props.progress > 0}><div class={s.priceProgress} style={{ width: `${props.progress}%` }} /></Show>
    </div>
  </button>;
}

const initial: number[] = [];
const batch = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function PriceAudit() {
  const [items, setItems] = createSignal(initial);
  return <div class={s.column}>
    <button id="create" class={s.small} onClick={() => setItems(batch)} />
    <button id="clear" class={s.small} onClick={() => setItems(initial)} />
    <For each={items()} keyed={true}>{item => <PriceCard id={"price-" + String(item)} title={String(item)}
      subtitle={String("subtitle")} badge={String("badge")} detail={String("detail")} progress={30}
      wide={false} completed={false} fresh={false} tagged={true} highlighted={false} active={true}
      rating={String("7.2")} kind={String("film")} keyLabel={String("item")}
      onPress={() => {}} onChanged={(_value: boolean) => {}} handle={(_element: ElementRef) => {}} />}
    </For>
  </div>;
}
