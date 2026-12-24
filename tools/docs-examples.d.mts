export interface Block { lang: string; meta: Record<string, string>; text: string; line: number }
export interface Example { main: Block; extra: Block[] }
export function examples(text: string): Example[];
export function writeExample(example: Example, directory: string): string;
