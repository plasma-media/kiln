import { For, createSignal } from "@plasma-media/kiln";
import type { Profile as Data } from "./store";
import s from "./P.module.css";

export function Profile() {
  const [form, setForm] = createSignal<Data>({ name: "Ann", city: "Riga", age: 30, tags: [], address: { street: "Main", zip: "1000" } });
  const [saved, setSaved] = createSignal<Data | null>(null);
  const [errors, setErrors] = createSignal<Record<string, string>>({});
  const name = (value: string) => setForm(prev => ({ ...prev, name: value }));
  const fill = () => {
    setForm({ ...form(), city: "Oslo", age: form().age + 1, address: { ...form().address, zip: "2000" }, tags: form().tags.concat(["new"]) });
    setErrors({ ...errors(), name: "short" });
  };
  const save = () => {
    const current = form();
    if (current.name.length < 2) { setErrors({ name: "short" }); return; }
    setSaved({ ...current });
  };
  const summary = () => { const last = saved(); return last === null ? "-" : last.name + " " + last.city + " " + String(last.age) + " " + last.address.zip; };
  const problem = () => errors()["name"] ?? "ok";
  return <div class={s.col}>
    <input class={s.line} value={form().name} onInput={name} />
    <button id="fill" class={s.line} onClick={fill}><span>{form().city}</span></button>
    <button id="save" class={s.line} onClick={save}><span>{summary()}</span></button>
    <span class={s.line}>{problem()}</span>
    <For each={form().tags}>{tag => <span class={s.line}>{tag}</span>}</For>
  </div>;
}
