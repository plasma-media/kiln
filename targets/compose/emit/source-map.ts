export interface KotlinSourceMapEntry {
  kotlinLine: number; // 1-based
  kotlinColumn?: number;
  kotlinEndLine?: number;
  kotlinEndColumn?: number;
  sourceEnd?: number;
  sourceFile: string;
  sourceLine: number; // 1-based
  sourceColumn: number; // 1-based UTF-16
}

export interface KotlinSourceMap {
  version: 1;
  packageName?: string;
  generatedFile: string;
  mappings: KotlinSourceMapEntry[];
}

export function lookupKotlinLocation(
  map: KotlinSourceMap,
  kotlinLine: number,
  kotlinColumn?: number,
): { file: string; line: number; column: number } | undefined {
  if (map.mappings.some(entry => entry.kotlinColumn !== undefined)) {
    const entry = map.mappings.filter(entry =>
      kotlinLine >= entry.kotlinLine && kotlinLine <= (entry.kotlinEndLine ?? entry.kotlinLine)
      && (kotlinColumn === undefined ||
        (kotlinLine > entry.kotlinLine || kotlinColumn >= (entry.kotlinColumn ?? 1)) &&
        (kotlinLine < (entry.kotlinEndLine ?? entry.kotlinLine) || kotlinColumn < (entry.kotlinEndColumn ?? Infinity))))
      .sort((a, b) =>
        (b.kotlinLine - a.kotlinLine)
        || ((b.kotlinColumn ?? 1) - (a.kotlinColumn ?? 1))
        || ((a.kotlinEndLine ?? a.kotlinLine) - (b.kotlinEndLine ?? b.kotlinLine))
        || ((a.kotlinEndColumn ?? Infinity) - (b.kotlinEndColumn ?? Infinity)))[0];
    return entry && { file: entry.sourceFile, line: entry.sourceLine, column: entry.sourceColumn };
  }
  let best: KotlinSourceMapEntry | undefined;
  for (const entry of map.mappings) {
    if (entry.kotlinLine === kotlinLine) {
      return { file: entry.sourceFile, line: entry.sourceLine, column: entry.sourceColumn };
    }
    if (entry.kotlinLine < kotlinLine && (!best || entry.kotlinLine > best.kotlinLine)) {
      best = entry;
    }
  }
  return best ? { file: best.sourceFile, line: best.sourceLine, column: best.sourceColumn } : undefined;
}

export function resolveKotlinStackTrace(
  stackTrace: string,
  maps: ReadonlyMap<string, KotlinSourceMap> | readonly KotlinSourceMap[],
): string {
  const mapList: readonly KotlinSourceMap[] = Array.isArray(maps)
    ? maps
    : [...(maps as ReadonlyMap<string, KotlinSourceMap>).values()];

  const findMap = (fqn: string | undefined, fileName: string): KotlinSourceMap | undefined => {
    if (fqn) {
      const exact = mapList.find(
        m => m.generatedFile === fileName && m.packageName && fqn.startsWith(`${m.packageName}.`),
      );
      if (exact) return exact;
    }
    if (!Array.isArray(maps)) {
      const direct = (maps as ReadonlyMap<string, KotlinSourceMap>).get(fileName);
      if (direct) return direct;
    }
    return mapList.find(m => m.generatedFile === fileName);
  };

  return stackTrace.replace(
    /(\bat\s+([A-Za-z0-9_$.]+)\s*)?\(([A-Za-z0-9_.-]+\.kt):(\d+)\)/g,
    (full, atPrefix: string | undefined, fqn: string | undefined, fileName: string, lineStr: string) => {
      const map = findMap(fqn, fileName);
      if (!map) return full;
      const loc = lookupKotlinLocation(map, Number(lineStr));
      if (!loc) return full;
      return `${atPrefix ?? ""}(${fileName}:${lineStr} -> ${loc.file}:${loc.line}:${loc.column})`;
    },
  );
}