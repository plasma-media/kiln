export interface SourceMapV3 {
  version: 3;
  file: string;
  sources: string[];
  sourcesContent?: string[];
  names: string[];
  mappings: string;
}

export interface KotlinSourceMapEntry {
  kotlinLine: number; // 1-based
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

export function offsetToLineCol(lineStarts: readonly number[], offset: number): { line: number; column: number } {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (lineStarts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return { line: low + 1, column: offset - lineStarts[low] + 1 };
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function encodeVlq(value: number): string {
  let vlq = value < 0 ? ((-value) << 1) + 1 : value << 1;
  let out = "";
  do {
    let digit = vlq & 31;
    vlq >>>= 5;
    if (vlq > 0) digit |= 32;
    out += BASE64[digit];
  } while (vlq > 0);
  return out;
}

export interface LineMapping {
  genLine: number; // 0-based
  genCol: number; // 0-based
  sourceIndex: number;
  srcLine: number; // 0-based
  srcCol: number; // 0-based
}

export function buildSourceMapV3(
  file: string,
  sources: string[],
  mappings: LineMapping[],
  totalGenLines: number,
  sourcesContent?: string[],
): SourceMapV3 {
  const byLine: LineMapping[][] = Array.from({ length: totalGenLines }, () => []);
  for (const m of mappings) {
    if (m.genLine >= 0 && m.genLine < totalGenLines) {
      byLine[m.genLine].push(m);
    }
  }

  let prevSource = 0;
  let prevSrcLine = 0;
  let prevSrcCol = 0;

  const lines: string[] = [];
  for (let lineIdx = 0; lineIdx < totalGenLines; lineIdx++) {
    const segs = byLine[lineIdx].sort((a, b) => a.genCol - b.genCol);
    let prevGenCol = 0;
    const encoded: string[] = [];
    for (const seg of segs) {
      const part =
        encodeVlq(seg.genCol - prevGenCol) +
        encodeVlq(seg.sourceIndex - prevSource) +
        encodeVlq(seg.srcLine - prevSrcLine) +
        encodeVlq(seg.srcCol - prevSrcCol);
      encoded.push(part);
      prevGenCol = seg.genCol;
      prevSource = seg.sourceIndex;
      prevSrcLine = seg.srcLine;
      prevSrcCol = seg.srcCol;
    }
    lines.push(encoded.join(","));
  }

  return {
    version: 3,
    file,
    sources,
    ...(sourcesContent ? { sourcesContent } : {}),
    names: [],
    mappings: lines.join(";"),
  };
}

export function lookupKotlinLocation(
  map: KotlinSourceMap,
  kotlinLine: number,
): { file: string; line: number; column: number } | undefined {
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
