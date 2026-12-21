export type Locale = "ru" | "en" | "uk" | "kk";
export interface Translators {
  "catalog": {
    t(key: "home"): string;
    t(key: "player"): string;
    t(key: "results.count", args: { "count": number; "name": string }): string;
    t(key: "search"): string;
    t(key: "settings"): string;
  };
}
export type Namespace = keyof Translators;
export function useTranslation<N extends Namespace>(namespace: N): Translators[N];
export function setLocale(locale: Locale): void;
