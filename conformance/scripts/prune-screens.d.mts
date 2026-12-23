export function ownFiles(side: "Tv" | "Web"): string[];
export const colors: Record<"Tv" | "Web", string>;
export const frameColors: Record<"Tv" | "Web", string>;
export const pruneFiles: Record<string, string>;
export function writePruneProject(directory: string, files?: Record<string, string>): void;
