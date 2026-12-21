import { Box, Text, type Children } from "@plasma-media/kiln-primitives";

export function Label(props: { label: string; children?: Children }) {
  return <Box><Text>{props.label}</Text>{props.children}</Box>;
}
