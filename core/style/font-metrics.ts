/**
 * Reads vertical line-box metrics `(ascent + descent) / unitsPerEm` from an SFNT (.ttf / .otf) font.
 * Matches Chromium and native text layout: uses OS/2 typo metrics when `fsSelection` bit 7
 * (`USE_TYPO_METRICS`) is set, otherwise `hhea` ascent/descent.
 */
export function fontContentHeight(bytes: Uint8Array): number | undefined {
  if (bytes.length < 12) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = view.getUint16(4, false);
  if (bytes.length < 12 + numTables * 16) return undefined;
  const tables = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i < numTables; i++) {
    const base = 12 + i * 16;
    const tag = String.fromCharCode(bytes[base], bytes[base + 1], bytes[base + 2], bytes[base + 3]);
    const offset = view.getUint32(base + 8, false);
    const length = view.getUint32(base + 12, false);
    if (offset + length <= bytes.length) tables.set(tag, { offset, length });
  }
  const head = tables.get("head");
  if (!head || head.length < 20) return undefined;
  const upm = view.getUint16(head.offset + 18, false);
  if (upm <= 0) return undefined;

  const os2 = tables.get("OS/2");
  if (os2 && os2.length >= 74) {
    const fsSelection = view.getUint16(os2.offset + 62, false);
    if ((fsSelection & 0x0080) !== 0) {
      const typoAsc = view.getInt16(os2.offset + 68, false);
      const typoDesc = view.getInt16(os2.offset + 70, false);
      const total = typoAsc - typoDesc;
      if (total > 0) return Math.round((total / upm) * 1000) / 1000;
    }
  }
  const hhea = tables.get("hhea");
  if (hhea && hhea.length >= 10) {
    const asc = view.getInt16(hhea.offset + 4, false);
    const desc = view.getInt16(hhea.offset + 6, false);
    const total = asc - desc;
    if (total > 0) return Math.round((total / upm) * 1000) / 1000;
  }
  return undefined;
}
