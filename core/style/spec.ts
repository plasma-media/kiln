import catalogData from "../../spec/css/catalog.json" with { type: "json" };
import dialectData from "../../spec/css/dialect.json" with { type: "json" };
import tokenFixture from "../../spec/css/tokens-v2.json" with { type: "json" };
import registry from "../../spec/diagnostics.json" with { type: "json" };

export interface Property {
  grammar: string;
  units: string[];
  initial: string | Record<string, string>;
  animation: string;
  inherits: boolean;
  cost: string;
  expandsTo?: string[];
  expansion?: string;
}

export const catalog = catalogData.properties as Record<string, Property>;
export const catalogFile = catalogData;
export const properties = { ...catalog, ...catalogData.internalLonghands } as Record<string, Property>;
export const dialect = dialectData;
export const diagnostics = registry.diagnostics;
export const cssSpecUrls = ["catalog", "dialect", "tokens-v2"].map(name => new URL(`../../spec/css/${name}.json`, import.meta.url))
  .concat(new URL("../../spec/diagnostics.json", import.meta.url));

if ([catalogData.version, dialect.version, tokenFixture.version, registry.version].some(version => version !== 1)) {
  throw new Error("Unsupported CSS specification version.");
}

export const defaultTheme = Object.fromEntries(Object.values(tokenFixture.tokens).map(token => [token.css, String(token.value)]));
