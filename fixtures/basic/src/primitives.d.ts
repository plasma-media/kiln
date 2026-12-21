declare namespace JSX {
  interface Element {}
}

declare module "*.module.css" {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}

declare function Box(props: { title?: string; class?: string; children?: JSX.Element }): JSX.Element;
declare function Button(props: { title: string }): JSX.Element;
