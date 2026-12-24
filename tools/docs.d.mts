export const root: string;
export const api: string;
export const generators: Record<string, () => string>;
export function render(text: string, file: string): string;
export function documents(): string[];
