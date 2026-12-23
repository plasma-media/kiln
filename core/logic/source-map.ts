import { GenMapping, addSegment, setSourceContent, toEncodedMap } from "@jridgewell/gen-mapping";

export interface SourceMapV3 {
  version: 3;
  file: string;
  sources: string[];
  sourcesContent?: string[];
  names: string[];
  mappings: string;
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
  const map = new GenMapping({ file });
  if (sourcesContent) {
    for (let i = 0; i < sources.length; i++) {
      if (sourcesContent[i] !== undefined) {
        setSourceContent(map, sources[i], sourcesContent[i]);
      }
    }
  }
  for (const m of mappings) {
    if (m.genLine >= 0 && m.genLine < totalGenLines) {
      const source = sources[m.sourceIndex];
      if (source !== undefined) {
        addSegment(map, m.genLine, m.genCol, source, m.srcLine, m.srcCol);
      }
    }
  }
  const encoded = toEncodedMap(map);
  return {
    version: 3,
    file: encoded.file ?? file,
    sources: encoded.sources.length > 0 ? encoded.sources.map(s => s ?? "") : sources,
    ...(sourcesContent
      ? { sourcesContent: encoded.sourcesContent?.map(c => c ?? "") ?? sourcesContent }
      : {}),
    names: [...encoded.names],
    mappings: encoded.mappings,
  };
}

