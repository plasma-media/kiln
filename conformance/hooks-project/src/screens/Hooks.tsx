import { Button, Show, Text, createSignal, useQuery } from "@plasma-media/kiln";
import { useToggle } from "../../shared/toggle";
import { titleOptions, useCounter, useDoubled, useHeading, useLatest, useOwned, usePages, usePulse, useStep, useTitle } from "../state/counter";
import { count } from "../state/log";

function useLabel(prefix: string) {
  const [value, setValue] = useLatest(prefix);
  return { value, setValue };
}

function Ticker(props: { name: string }) {
  const ticks = useOwned(props.name);
  usePulse(`${props.name} pulse`);
  return <Text id={`${props.name}-ticks`}>{`${ticks()}`}</Text>;
}

export default function Hooks() {
  const first = useCounter(1);
  const second = useCounter(10);
  const chain = useDoubled(3);
  const [on, toggle] = useToggle(false);
  const label = useLabel("start");
  const title = useTitle(7);
  const direct = useQuery(titleOptions(8));
  const pages = usePages();
  const { count: picked, add: pick } = useCounter(40);
  const [step, setStep, bump] = useStep(2);
  const { heading, kind } = useHeading();
  const [seen, setSeen] = createSignal(0);
  return <Box>
    <Text id="first">{`${first.count()}`}</Text>
    <Text id="second">{`${second.count()}`}</Text>
    <Text id="chain">{`${chain.count()} ${chain.doubled()}`}</Text>
    <Text id="label">{label.value()}</Text>
    <Text id="title">{`${title().data ?? ""} ${direct().data ?? ""}`}</Text>
    <Text id="pages">{pages().pages.join(", ")}</Text>
    <Button id="more" onClick={() => pages().fetchNextPage()} />
    <Text id="picked">{`${picked()} ${step()}`}</Text>
    <Button id="pick" onClick={() => { pick(); bump(); }} />
    <Button id="set-step" onClick={() => setStep(value => value * 10)} />
    <Text id="heading">{`${heading()} ${kind()}`}</Text>
    <Text id="loads">{`${seen()}`}</Text>
    <Button id="add" onClick={() => { first.add(); chain.add(); label.setValue("changed"); setSeen(count("load ")); }} />
    <Button id="toggle" onClick={() => toggle()} />
    <Show when={on()}><Ticker name="a" /></Show>
    <Show when={on()}><Ticker name="b" /></Show>
  </Box>;
}
