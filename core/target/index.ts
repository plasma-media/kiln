import type { ProjectIr } from "../ir/index.ts";
import type { CssIr } from "../style/index.ts";
import type { LogicProjectIr } from "../logic/index.ts";
import type { Diagnostic, RouteDefinition, TranslationCatalog, UiModule } from "../parse/index.ts";
import type { CssCheckContext, ProjectGraph } from "../parse/index.ts";
import { capabilities, type Capability } from "./capabilities.ts";

export { capabilities };
export type { Capability };

/** Чего нет в цели и чем это заменить. */
export type SupportStatus = "implemented" | { unsupported: string };

export interface TargetInput {
  ir: ProjectIr;
  css?: CssIr;
  cssSources?: Record<string, string>;
  views: UiModule[];
  logic?: LogicProjectIr;
  logicSources?: Record<string, string>;
  translations?: TranslationCatalog;
  routes?: RouteDefinition[];
  contractsPackage: string;
  /** Платформа сборки, одна из `KilnTarget.platforms`; её подставляет `checkTarget` и `build`. */
  platform?: string;
  /** Помощники ядра для CSS-проверок цели; есть только после разбора с CSS. */
  cssChecks?: CssCheckContext;
  /** Тексты файлов маршрутов и переводов (ключ — путь из их span): точные позиции возможностей проекта. */
  sources?: Record<string, string>;
  /** Граф объявлений: по нему убирается то, что достижимо только из свёрнутых веток. */
  graph?: ProjectGraph;
  /** Текст, убранный свёрткой, по файлам; заполняет `foldPlatform`. */
  dead?: Record<string, { start: number; end: number }[]>;
  /** Бинарные файлы шрифтов из `@font-face`: `assetName` → байты файла. */
  fontAssets?: Record<string, Uint8Array>;
}

export type TargetOutput = string | Uint8Array;

export interface KilnTarget {
  id: string;
  /** Платформы цели — значения `usePlatform()`; первая — по умолчанию. */
  platforms: readonly string[];
  /** Платформы, где `useTvMode()` постоянен, пока проект не зовёт `setTvMode`. */
  tvMode?: Readonly<Record<string, boolean>>;
  /**
   * Статус на каждую возможность. `Record<Capability, …>` намеренно полный:
   * добавили возможность в ядро — typecheck падает у каждой цели, пока она не объявит статус.
   */
  capabilities: Record<Capability, SupportStatus>;
  cssSupport(property: string): SupportStatus;
  /** Запреты, верные только для этой цели. */
  /** `refused`: an error is already found, so the project will not be emitted. */
  check(input: TargetInput, refused?: boolean): Diagnostic[];
  /** Все файлы цели: путь → содержимое. */
  emit(input: TargetInput): Map<string, TargetOutput>;
}

export * from "./usage.ts";
export * from "./platform.ts";
export * from "./prune.ts";