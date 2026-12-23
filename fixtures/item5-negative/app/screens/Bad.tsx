import { Text, useNavigate, useTranslation, useQuery, createSignal, createMemo, createEffect, onCleanup } from "@plasma-media/kiln";

export function BadUseNavigate(): number {
  useNavigate();
  return 0;
}

export function BadUseTranslation(): number {
  const tr = useTranslation("ns");
  return 0;
}

export function BadUseQuery(): number {
  useQuery({ queryKey: ["k"], queryFn: () => Promise.resolve(1) });
  return 0;
}

export function BadCreateSignal(): number {
  createSignal(0);
  return 0;
}

export function BadCreateMemo(): number {
  createMemo(() => 1);
  return 0;
}

export function BadCreateEffect(): number {
  createEffect(() => 1, () => {});
  return 0;
}

export function BadOnCleanup(): number {
  onCleanup(() => {});
  return 0;
}

export function BadAmbientNavigate(): number {
  navigate({ to: "/" });
  return 0;
}

export function BadMain(props: { value: number }) {
  return <Text>{String(props.value)}</Text>;
}