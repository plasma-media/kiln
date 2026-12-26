import { FocusGroup, VirtualList } from "@plasma-media/kiln";
import s from "./DpadShelves.module.css";

const ITEMS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
const ROWS = ["a", "b", "c", "d", "e", "f"];

export function DpadShelves() {
  return (
    <div class={s.screen}>
      <FocusGroup id="ga" kind="grid" targets={ITEMS.map(item => "a-" + item)} listId="row-a" outerListId="box" outerKey="a" down="gb" initialFocus="a-1" />
      <FocusGroup id="gb" kind="grid" targets={ITEMS.map(item => "b-" + item)} listId="row-b" outerListId="box" outerKey="b" up="ga" down="gc" />
      <FocusGroup id="gc" kind="grid" targets={ITEMS.map(item => "c-" + item)} listId="row-c" outerListId="box" outerKey="c" up="gb" down="gd" />
      <FocusGroup id="gd" kind="grid" targets={ITEMS.map(item => "d-" + item)} listId="row-d" outerListId="box" outerKey="d" up="gc" down="ge" />
      <FocusGroup id="ge" kind="grid" targets={ITEMS.map(item => "e-" + item)} listId="row-e" outerListId="box" outerKey="e" up="gd" down="gf" />
      <FocusGroup id="gf" kind="grid" targets={ITEMS.map(item => "f-" + item)} listId="row-f" outerListId="box" outerKey="f" up="ge" />
      <VirtualList id="box" direction="vertical" class={s.column} items={ROWS} keyed={(row: string) => row} itemSize={150}>
        {row => (
          <div class={s.shelf}>
            <VirtualList id={"row-" + row()} direction="horizontal" class={s.list} items={ITEMS.map(item => row() + "-" + item)} keyed={(item: string) => item} itemSize={130}>
              {item => <div class={s.item}><button id={item()} class={s.button} /></div>}
            </VirtualList>
          </div>
        )}
      </VirtualList>
    </div>
  );
}
