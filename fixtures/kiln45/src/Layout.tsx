import type { JSX } from "@plasma-media/kiln/jsx-runtime";

export function Layout(props: { children?: JSX.Element }) {
  return <div>{props.children}</div>;
}

export function Frame(props: { children: JSX.Element; title?: string }) {
  return <div aria-label={props.title}>{props.children}</div>;
}
