export default function Screen(props: { title?: string }) {
  return <span>{props.title ?? ""}</span>;
}
