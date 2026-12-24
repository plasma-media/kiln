import { For, Show, createMemo, createSignal } from "@plasma-media/kiln";
import { initial } from "./store";
import type { Task } from "./store";
import s from "./P.module.css";

export function Todo() {
  const [tasks, setTasks] = createSignal<Task[]>(initial);
  const [draft, setDraft] = createSignal("delta");
  let counter = initial.length;
  const add = () => {
    const title = draft().trim();
    if (title === "") return;
    counter += 1;
    setTasks([...tasks(), { id: String(counter), title, done: false, priority: 0 }]);
    setDraft("");
  };
  const remove = (id: string) => setTasks(prev => prev.filter(task => task.id !== id));
  const toggle = (id: string) => setTasks(prev => prev.map(task => task.id === id ? { ...task, done: !task.done } : task));
  const bump = (id: string) => {
    const next = tasks().slice();
    const index = next.findIndex(task => task.id === id);
    if (index < 0) return;
    next[index] = { ...next[index], priority: next[index].priority + 1 };
    setTasks(next);
  };
  const left = createMemo(() => tasks().filter(task => !task.done).length);
  const change = () => { add(); };
  const act = () => { remove("2"); };
  const label = (task: Task) => task.title + (task.done ? "+" : "-") + String(task.priority);
  return <div class={s.col}>
    <input class={s.line} value={draft()} onInput={setDraft} />
    <button id="add" class={s.line} onClick={change}><span>{draft()}</span></button>
    <button id="remove" class={s.line} onClick={act}><span>{String(left())}</span></button>
    <button id="toggle" class={s.line} onClick={() => toggle("1")}><span>{String(tasks().length)}</span></button>
    <button id="bump" class={s.line} onClick={() => bump("3")}><span>{String(1)}</span></button>
    <For each={tasks()} keyed={(task: Task) => task.id}>
      {task => <span class={s.line}>{label(task())}</span>}
    </For>
    <Show when={tasks().length === 0}><span class={s.line}>{String(0)}</span></Show>
  </div>;
}
