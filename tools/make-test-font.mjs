#!/usr/bin/env node
// Generates minimal open-license (Apache-2.0) TrueType (.ttf) test fonts with metrics
// clearly distinct from Inter and Roboto:
// - Regular (400): advanceWidth = 1000 (1.0em), ascent = 1200, descent = -400 (contentHeight = 1.60)
// - Bold    (700): advanceWidth = 1250 (1.25em), ascent = 1200, descent = -400 (contentHeight = 1.60)
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

function u16(v) { const b = Buffer.alloc(2); b.writeUInt16BE(v & 0xffff, 0); return b; }
function s16(v) { const b = Buffer.alloc(2); b.writeInt16BE(v, 0); return b; }
function u32(v) { const b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0, 0); return b; }

function pad4(buf) {
  const rem = buf.length % 4;
  return rem ? Buffer.concat([buf, Buffer.alloc(4 - rem)]) : buf;
}

function checksum(buf) {
  const p = pad4(buf);
  let sum = 0;
  for (let i = 0; i < p.length; i += 4) sum = (sum + p.readUInt32BE(i)) >>> 0;
  return sum;
}

/** Builds a simple 1-contour rectangular glyph (4 on-curve points). */
function makeRectGlyph(xMin, yMin, xMax, yMax) {
  // numberOfContours=1, xMin, yMin, xMax, yMax, endPtsOfContours=[3], instructionLength=0
  // flags: 4 points, each on-curve (0x01) + x-short/positive or 2-byte delta -> use 2-byte signed deltas (flag=0x01)
  const xs = [xMin, xMax, xMax, xMin];
  const ys = [yMin, yMin, yMax, yMax];
  const dx = [xs[0], xs[1] - xs[0], xs[2] - xs[1], xs[3] - xs[2]];
  const dy = [ys[0], ys[1] - ys[0], ys[2] - ys[1], ys[3] - ys[2]];
  const parts = [
    s16(1), s16(xMin), s16(yMin), s16(xMax), s16(yMax),
    u16(3), // endPtsOfContours[0]
    u16(0), // instructionLength
    Buffer.from([0x01, 0x01, 0x01, 0x01]),
    ...dx.map(s16),
    ...dy.map(s16),
  ];
  return pad4(Buffer.concat(parts));
}

export function buildTestTtf({ family = "KilnWide", style = "Regular", weight = 400, advance = 1000, ascent = 1200, descent = -400 } = {}) {
  const upm = 1000;
  const isBold = weight >= 600;
  // Glyphs: 0 = .notdef, 1 = space (0x20), 2..95 = ASCII 0x21..0x7E
  const firstChar = 0x20;
  const lastChar = 0x7e;
  const numGlyphs = 1 + (lastChar - firstChar + 1); // 96 glyphs

  const glyphBuffers = [];
  const offsets = [];
  let cursor = 0;
  for (let gid = 0; gid < numGlyphs; gid++) {
    offsets.push(cursor);
    let g;
    if (gid === 1) {
      g = Buffer.alloc(0); // space: empty glyph
    } else if (gid === 0) {
      g = makeRectGlyph(80, 0, advance - 80, 700);
    } else {
      const code = firstChar + (gid - 1);
      // Vary height slightly by char class (caps/digits taller than lowercase) for visual clarity
      const tall = (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a);
      const top = tall ? 760 : 540;
      const pad = isBold ? 60 : 120;
      g = makeRectGlyph(pad, 0, advance - pad, top);
    }
    glyphBuffers.push(g);
    cursor += g.length;
  }
  offsets.push(cursor);
  const glyf = Buffer.concat(glyphBuffers);
  // loca (format 1 = 32-bit offsets)
  const loca = Buffer.concat(offsets.map(u32));

  // head (54 bytes)
  const head = Buffer.alloc(54);
  head.writeUInt32BE(0x00010000, 0); // version
  head.writeUInt32BE(0x00010000, 4); // fontRevision
  head.writeUInt32BE(0, 8);          // checkSumAdjustment (filled later)
  head.writeUInt32BE(0x5f0f3cf5, 12);// magicNumber
  head.writeUInt16BE(0x000b, 16);    // flags
  head.writeUInt16BE(upm, 18);       // unitsPerEm
  // created/modified = 0 (deterministic)
  head.writeInt16BE(0, 36);          // xMin
  head.writeInt16BE(descent, 38);    // yMin
  head.writeInt16BE(advance, 40);    // xMax
  head.writeInt16BE(ascent, 42);     // yMax
  head.writeUInt16BE(isBold ? 1 : 0, 44); // macStyle
  head.writeUInt16BE(8, 46);         // lowestRecPPEM
  head.writeInt16BE(2, 48);          // fontDirectionHint
  head.writeInt16BE(1, 50);          // indexToLocFormat = 1 (long)
  head.writeInt16BE(0, 52);          // glyphDataFormat

  // hhea (36 bytes)
  const hhea = Buffer.alloc(36);
  hhea.writeUInt32BE(0x00010000, 0);
  hhea.writeInt16BE(ascent, 4);
  hhea.writeInt16BE(descent, 6);
  hhea.writeInt16BE(0, 8);           // lineGap
  hhea.writeUInt16BE(advance, 10);   // advanceWidthMax
  hhea.writeInt16BE(0, 12);          // minLeftSideBearing
  hhea.writeInt16BE(0, 14);          // minRightSideBearing
  hhea.writeInt16BE(advance, 16);    // xMaxExtent
  hhea.writeInt16BE(1, 18);          // caretSlopeRise
  hhea.writeInt16BE(0, 20);          // caretSlopeRun
  hhea.writeInt16BE(0, 32);          // metricDataFormat
  hhea.writeUInt16BE(numGlyphs, 34); // numberOfHMetrics

  // maxp (version 1.0, 32 bytes)
  const maxp = Buffer.alloc(32);
  maxp.writeUInt32BE(0x00010000, 0);
  maxp.writeUInt16BE(numGlyphs, 4);
  maxp.writeUInt16BE(4, 6);          // maxPoints
  maxp.writeUInt16BE(1, 8);          // maxContours
  maxp.writeUInt16BE(2, 16);         // maxZones

  // hmtx: advanceWidth + lsb per glyph
  const hmtxParts = [];
  for (let gid = 0; gid < numGlyphs; gid++) {
    hmtxParts.push(u16(advance), s16(gid === 1 ? 0 : 60));
  }
  const hmtx = Buffer.concat(hmtxParts);

  // cmap: format 4 single segment [0x20..0x7E] -> gid 1..95, plus sentinel 0xFFFF
  const segCount = 2;
  const segCountX2 = segCount * 2;
  const subtable = Buffer.concat([
    u16(4), u16(14 + segCount * 8 + 2), u16(0),
    u16(segCountX2), u16(4), u16(1), u16(0),
    u16(lastChar), u16(0xffff),       // endCode
    u16(0),                           // reservedPad
    u16(firstChar), u16(0xffff),      // startCode
    s16(1 - firstChar), s16(1),       // idDelta
    u16(0), u16(0),                   // idRangeOffset
  ]);
  const cmap = Buffer.concat([
    u16(0), u16(2), // version, numTables (platform 0 + platform 3)
    u16(0), u16(3), u32(4 + 16), // Unicode BMP
    u16(3), u16(1), u32(4 + 16), // Windows Unicode BMP
    subtable,
  ]);

  // OS/2 (version 4, 96 bytes)
  const os2 = Buffer.alloc(96);
  os2.writeUInt16BE(4, 0);           // version
  os2.writeInt16BE(advance, 2);      // xAvgCharWidth
  os2.writeUInt16BE(weight, 4);      // usWeightClass
  os2.writeUInt16BE(5, 6);           // usWidthClass (normal)
  os2.writeUInt16BE(0, 8);           // fsType (installable)
  os2.writeInt16BE(650, 10);         // ySubscriptXSize
  os2.writeInt16BE(600, 12);         // ySubscriptYSize
  os2.writeInt16BE(0, 14);
  os2.writeInt16BE(75, 16);
  os2.writeInt16BE(650, 18);
  os2.writeInt16BE(600, 20);
  os2.writeInt16BE(0, 22);
  os2.writeInt16BE(350, 24);
  os2.writeInt16BE(50, 26);          // yStrikeoutSize
  os2.writeInt16BE(300, 28);         // yStrikeoutPosition
  os2.write("KILN", 58, 4, "ascii"); // achVendID
  // fsSelection: bit 5 = BOLD, bit 6 = REGULAR, bit 7 = USE_TYPO_METRICS
  os2.writeUInt16BE((isBold ? 0x0020 : 0x0040) | 0x0080, 62);
  os2.writeUInt16BE(firstChar, 64);
  os2.writeUInt16BE(lastChar, 66);
  os2.writeInt16BE(ascent, 68);      // sTypoAscender
  os2.writeInt16BE(descent, 70);     // sTypoDescender
  os2.writeInt16BE(0, 72);           // sTypoLineGap
  os2.writeUInt16BE(ascent, 74);     // usWinAscent
  os2.writeUInt16BE(-descent, 76);   // usWinDescent
  os2.writeUInt32BE(1, 78);          // ulCodePageRange1 (Latin 1)
  os2.writeInt16BE(540, 86);         // sxHeight
  os2.writeInt16BE(760, 88);         // sCapHeight
  os2.writeUInt16BE(0, 90);          // usDefaultChar
  os2.writeUInt16BE(0x20, 92);       // usBreakChar
  os2.writeUInt16BE(1, 94);          // usMaxContext

  // name table (platform 3, encoding 1, language 0x0409, UTF-16BE)
  const fullName = `${family} ${style}`;
  const psName = `${family}-${style}`.replace(/\s+/g, "");
  const nameEntries = [
    [1, family],
    [2, style],
    [3, fullName],
    [4, fullName],
    [5, "Version 1.0"],
    [6, psName],
    [13, "Apache-2.0"],
  ];
  const strBufs = nameEntries.map(([, str]) => {
    const b = Buffer.alloc(str.length * 2);
    for (let i = 0; i < str.length; i++) b.writeUInt16BE(str.charCodeAt(i), i * 2);
    return b;
  });
  let strOff = 0;
  const records = nameEntries.map(([id], idx) => {
    const len = strBufs[idx].length;
    const rec = Buffer.concat([u16(3), u16(1), u16(0x0409), u16(id), u16(len), u16(strOff)]);
    strOff += len;
    return rec;
  });
  const nameHeaderSize = 6 + records.length * 12;
  const name = Buffer.concat([u16(0), u16(records.length), u16(nameHeaderSize), ...records, ...strBufs]);

  // post (version 3.0, 32 bytes)
  const post = Buffer.alloc(32);
  post.writeUInt32BE(0x00030000, 0);
  post.writeInt16BE(-100, 8);        // underlinePosition
  post.writeInt16BE(50, 10);         // underlineThickness

  const tables = [
    ["OS/2", os2],
    ["cmap", cmap],
    ["glyf", glyf],
    ["head", head],
    ["hhea", hhea],
    ["hmtx", hmtx],
    ["loca", loca],
    ["maxp", maxp],
    ["name", name],
    ["post", post],
  ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const numTables = tables.length;
  const searchRange = Math.pow(2, Math.floor(Math.log2(numTables))) * 16;
  const entrySelector = Math.floor(Math.log2(numTables));
  const rangeShift = numTables * 16 - searchRange;
  const offsetTable = Buffer.concat([u32(0x00010000), u16(numTables), u16(searchRange), u16(entrySelector), u16(rangeShift)]);

  let tableOffset = 12 + numTables * 16;
  const dirParts = [];
  const dataParts = [];
  let headOffset = 0;
  for (const [tag, raw] of tables) {
    if (tag === "head") headOffset = tableOffset;
    const padded = pad4(raw);
    dirParts.push(Buffer.from(tag, "ascii"), u32(checksum(raw)), u32(tableOffset), u32(raw.length));
    dataParts.push(padded);
    tableOffset += padded.length;
  }
  const font = Buffer.concat([offsetTable, ...dirParts, ...dataParts]);
  const wholeChecksum = checksum(font);
  font.writeUInt32BE((0xb1b0afba - wholeChecksum) >>> 0, headOffset + 8);
  return font;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const outDir = resolve(process.argv[2] ?? "fixtures/kiln34/src/fonts");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, "custom-regular.ttf"), buildTestTtf({ family: "CustomSans", style: "Regular", weight: 400, advance: 1000, ascent: 1200, descent: -400 }));
  writeFileSync(resolve(outDir, "custom-bold.ttf"), buildTestTtf({ family: "CustomSans", style: "Bold", weight: 700, advance: 1250, ascent: 1200, descent: -400 }));
  console.log("Wrote custom-regular.ttf and custom-bold.ttf to", outDir);
}
