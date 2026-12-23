export interface KilnStylelintOptions { targets?: ("compose" | "dom")[] | string[] }
export function kilnStylelint(options?: KilnStylelintOptions): { rules: Record<string, unknown> };
declare const config: { rules: Record<string, unknown> };
export default config;
