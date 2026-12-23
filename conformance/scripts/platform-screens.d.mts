export const markupForms: Record<string, string>;
export const handlerForms: Record<string, string>;
export function alive(on: string, platform: string): boolean;
export const platformScreens: Record<string, string>;
export function writePlatformProject(directory: string, screens?: Record<string, string>, files?: Record<string, string>): void;
