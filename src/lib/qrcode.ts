export type QrSvgOptions = {
  size?: number;
  margin?: number;
};

type VersionSpec = {
  version: number;
  byteCapacity: number;
  dataCodewords: number;
  ecCodewordsPerBlock: number;
  group1Blocks: number;
  group1DataCodewords: number;
  group2Blocks: number;
  group2DataCodewords: number;
  alignmentCenters: number[];
};

// ISO/IEC 18004 Table 7 & Table 9 for Error Correction Level M, Versions 1–10.
const VERSION_SPECS: readonly VersionSpec[] = [
  {
    version: 1,
    byteCapacity: 14,
    dataCodewords: 16,
    ecCodewordsPerBlock: 10,
    group1Blocks: 1,
    group1DataCodewords: 16,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: []
  },
  {
    version: 2,
    byteCapacity: 26,
    dataCodewords: 28,
    ecCodewordsPerBlock: 16,
    group1Blocks: 1,
    group1DataCodewords: 28,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 18]
  },
  {
    version: 3,
    byteCapacity: 42,
    dataCodewords: 44,
    ecCodewordsPerBlock: 26,
    group1Blocks: 1,
    group1DataCodewords: 44,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 22]
  },
  {
    version: 4,
    byteCapacity: 62,
    dataCodewords: 64,
    ecCodewordsPerBlock: 18,
    group1Blocks: 2,
    group1DataCodewords: 32,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 26]
  },
  {
    version: 5,
    byteCapacity: 84,
    dataCodewords: 86,
    ecCodewordsPerBlock: 24,
    group1Blocks: 2,
    group1DataCodewords: 43,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 30]
  },
  {
    version: 6,
    byteCapacity: 106,
    dataCodewords: 108,
    ecCodewordsPerBlock: 16,
    group1Blocks: 4,
    group1DataCodewords: 27,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 34]
  },
  {
    version: 7,
    byteCapacity: 122,
    dataCodewords: 124,
    ecCodewordsPerBlock: 18,
    group1Blocks: 4,
    group1DataCodewords: 31,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 22, 38]
  },
  {
    version: 8,
    byteCapacity: 152,
    dataCodewords: 154,
    ecCodewordsPerBlock: 22,
    group1Blocks: 2,
    group1DataCodewords: 38,
    group2Blocks: 2,
    group2DataCodewords: 39,
    alignmentCenters: [6, 24, 42]
  },
  {
    version: 9,
    byteCapacity: 180,
    dataCodewords: 182,
    ecCodewordsPerBlock: 22,
    group1Blocks: 3,
    group1DataCodewords: 36,
    group2Blocks: 2,
    group2DataCodewords: 37,
    alignmentCenters: [6, 26, 46]
  },
  {
    version: 10,
    byteCapacity: 213,
    dataCodewords: 216,
    ecCodewordsPerBlock: 26,
    group1Blocks: 4,
    group1DataCodewords: 43,
    group2Blocks: 1,
    group2DataCodewords: 44,
    alignmentCenters: [6, 28, 50]
  }
];

// GF(256) lookup tables using primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D).
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) {
      value ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) {
    return 0;
  }
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildGeneratorPolynomial(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function computeReedSolomonEc(data: Uint8Array, ecCount: number): Uint8Array {
  const generator = buildGeneratorPolynomial(ecCount);
  const remainder = new Uint8Array(ecCount);

  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ remainder[0];
    remainder.copyWithin(0, 1);
    remainder[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        remainder[j] ^= gfMul(generator[j + 1], factor);
      }
    }
  }

  return remainder;
}

function bchRemainder(value: number, dataBits: number, poly: number, polyDegree: number): number {
  let remainder = value << polyDegree;
  for (let i = dataBits - 1; i >= 0; i -= 1) {
    if (remainder & (1 << (i + polyDegree))) {
      remainder ^= poly << i;
    }
  }
  return (value << polyDegree) | remainder;
}

// Error correction level M format bits = 0b00; BCH(15,5) generator = 0x537; mask = 0x5412.
function getFormatBits(maskPattern: number): number {
  const ecLevelM = 0b00;
  const data = (ecLevelM << 3) | (maskPattern & 0b111);
  return bchRemainder(data, 5, 0x537, 10) ^ 0x5412;
}

// Version info for versions 7–40: BCH(18,6) generator = 0x1F25.
function getVersionBits(version: number): number {
  return bchRemainder(version, 6, 0x1f25, 12);
}

class BitBuffer {
  private readonly bytes: number[] = [];
  private bitLength = 0;

  append(value: number, length: number): void {
    for (let i = length - 1; i >= 0; i -= 1) {
      const bit = (value >>> i) & 1;
      const byteIndex = this.bitLength >>> 3;
      if (byteIndex >= this.bytes.length) {
        this.bytes.push(0);
      }
      if (bit === 1) {
        this.bytes[byteIndex] |= 0x80 >>> (this.bitLength & 7);
      }
      this.bitLength += 1;
    }
  }

  get length(): number {
    return this.bitLength;
  }

  toDataCodewords(totalCodewords: number): Uint8Array {
    // Terminator (up to 4 zero bits)
    const remainingBits = totalCodewords * 8 - this.bitLength;
    const terminatorLength = Math.min(4, Math.max(0, remainingBits));
    this.append(0, terminatorLength);

    // Byte alignment padding
    const misalign = this.bitLength & 7;
    if (misalign !== 0) {
      this.append(0, 8 - misalign);
    }

    const out = new Uint8Array(totalCodewords);
    out.set(this.bytes.slice(0, totalCodewords));

    let padIndex = 0;
    for (let i = this.bytes.length; i < totalCodewords; i += 1) {
      out[i] = padIndex % 2 === 0 ? 0xec : 0x11;
      padIndex += 1;
    }

    return out;
  }
}

function selectVersion(byteLength: number): VersionSpec {
  const spec = VERSION_SPECS.find((item) => byteLength <= item.byteCapacity);
  if (!spec) {
    throw new RangeError(
      `QR code payload exceeds maximum supported length (${VERSION_SPECS[VERSION_SPECS.length - 1].byteCapacity} bytes at Level M, versions 1–10).`
    );
  }
  return spec;
}

function encodeCodewords(payload: Uint8Array, spec: VersionSpec): Uint8Array {
  const buffer = new BitBuffer();
  // Byte mode indicator: 0100
  buffer.append(0b0100, 4);
  // Character count indicator: 8 bits for v1–9, 16 bits for v10
  const countBits = spec.version <= 9 ? 8 : 16;
  buffer.append(payload.length, countBits);
  for (let i = 0; i < payload.length; i += 1) {
    buffer.append(payload[i], 8);
  }

  const dataCodewords = buffer.toDataCodewords(spec.dataCodewords);

  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < spec.group1Blocks; i += 1) {
    const block = dataCodewords.slice(offset, offset + spec.group1DataCodewords);
    dataBlocks.push(block);
    ecBlocks.push(computeReedSolomonEc(block, spec.ecCodewordsPerBlock));
    offset += spec.group1DataCodewords;
  }
  for (let i = 0; i < spec.group2Blocks; i += 1) {
    const block = dataCodewords.slice(offset, offset + spec.group2DataCodewords);
    dataBlocks.push(block);
    ecBlocks.push(computeReedSolomonEc(block, spec.ecCodewordsPerBlock));
    offset += spec.group2DataCodewords;
  }

  const totalEc = ecBlocks.length * spec.ecCodewordsPerBlock;
  const interleaved = new Uint8Array(spec.dataCodewords + totalEc);
  let writeIndex = 0;
  const maxDataLength = Math.max(spec.group1DataCodewords, spec.group2DataCodewords);

  for (let i = 0; i < maxDataLength; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        interleaved[writeIndex] = block[i];
        writeIndex += 1;
      }
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i += 1) {
    for (const ecBlock of ecBlocks) {
      interleaved[writeIndex] = ecBlock[i];
      writeIndex += 1;
    }
  }

  return interleaved;
}

function createMatrix(size: number): boolean[][] {
  return Array.from({ length: size }, () => Array<boolean>(size).fill(false));
}

function drawFinderPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  topRow: number,
  leftCol: number
): void {
  const size = modules.length;
  for (let dr = -1; dr <= 7; dr += 1) {
    const r = topRow + dr;
    if (r < 0 || r >= size) continue;
    for (let dc = -1; dc <= 7; dc += 1) {
      const c = leftCol + dc;
      if (c < 0 || c >= size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const inInnerBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      modules[r][c] = inOuter && (inInnerBorder || inCenter);
      isFunction[r][c] = true;
    }
  }
}

function drawAlignmentPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number
): void {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const r = centerRow + dr;
      const c = centerCol + dc;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      modules[r][c] = dist === 0 || dist === 2;
      isFunction[r][c] = true;
    }
  }
}

function drawFunctionPatterns(modules: boolean[][], isFunction: boolean[][], spec: VersionSpec): void {
  const size = modules.length;

  // Timing patterns
  for (let i = 0; i < size; i += 1) {
    const dark = i % 2 === 0;
    modules[6][i] = dark;
    isFunction[6][i] = true;
    modules[i][6] = dark;
    isFunction[i][6] = true;
  }

  // Three finder patterns + 1-module separators
  drawFinderPattern(modules, isFunction, 0, 0);
  drawFinderPattern(modules, isFunction, 0, size - 7);
  drawFinderPattern(modules, isFunction, size - 7, 0);

  // Alignment patterns (skip the three corners occupied by finder patterns)
  const centers = spec.alignmentCenters;
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      const isTopLeft = i === 0 && j === 0;
      const isTopRight = i === 0 && j === centers.length - 1;
      const isBottomLeft = i === centers.length - 1 && j === 0;
      if (isTopLeft || isTopRight || isBottomLeft) continue;
      drawAlignmentPattern(modules, isFunction, centers[i], centers[j]);
    }
  }

  // Reserve format info modules
  for (let i = 0; i <= 8; i += 1) {
    isFunction[8][i] = true;
    isFunction[i][8] = true;
  }
  for (let i = 0; i < 8; i += 1) {
    isFunction[8][size - 1 - i] = true;
    isFunction[size - 1 - i][8] = true;
  }

  // Dark module
  modules[size - 8][8] = true;
  isFunction[size - 8][8] = true;

  // Version info (versions 7–10)
  if (spec.version >= 7) {
    const bits = getVersionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      modules[a][b] = bit;
      isFunction[a][b] = true;
      modules[b][a] = bit;
      isFunction[b][a] = true;
    }
  }
}

function drawFormatBits(modules: boolean[][], maskPattern: number): void {
  const size = modules.length;
  const bits = getFormatBits(maskPattern);

  // Copy 1: around top-left finder pattern (b14 at (8,0) down to b0 at (0,8))
  for (let i = 0; i <= 5; i += 1) {
    modules[8][i] = ((bits >>> (14 - i)) & 1) === 1;
  }
  modules[8][7] = ((bits >>> 8) & 1) === 1;
  modules[8][8] = ((bits >>> 7) & 1) === 1;
  modules[7][8] = ((bits >>> 6) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) {
    modules[5 - i][8] = ((bits >>> (5 - i)) & 1) === 1;
  }

  // Copy 2: bottom-left (b14..b8) and top-right (b7..b0)
  for (let i = 0; i < 7; i += 1) {
    modules[size - 1 - i][8] = ((bits >>> (14 - i)) & 1) === 1;
  }
  for (let i = 0; i < 8; i += 1) {
    modules[8][size - 8 + i] = ((bits >>> (7 - i)) & 1) === 1;
  }
}

function placeDataModules(modules: boolean[][], isFunction: boolean[][], codewords: Uint8Array): void {
  const size = modules.length;
  const totalBits = codewords.length * 8;
  let bitIndex = 0;
  let upward = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) {
      rightCol = 5;
    }
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j += 1) {
        const col = rightCol - j;
        if (isFunction[row][col]) continue;
        if (bitIndex < totalBits) {
          const byte = codewords[bitIndex >>> 3];
          const bit = (byte >>> (7 - (bitIndex & 7))) & 1;
          modules[row][col] = bit === 1;
          bitIndex += 1;
        }
      }
    }
    upward = !upward;
  }
}

function shouldMask(maskPattern: number, row: number, col: number): boolean {
  switch (maskPattern) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function applyMask(modules: boolean[][], isFunction: boolean[][], maskPattern: number): boolean[][] {
  const size = modules.length;
  const masked = modules.map((row) => row.slice());
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!isFunction[r][c] && shouldMask(maskPattern, r, c)) {
        masked[r][c] = !masked[r][c];
      }
    }
  }
  drawFormatBits(masked, maskPattern);
  return masked;
}

function matchesFinderLikePattern(line: boolean[], start: number): boolean {
  // 1:1:3:1:1 dark:light:dark:light:dark preceded or followed by 4 light modules
  const pattern =
    line[start] &&
    !line[start + 1] &&
    line[start + 2] &&
    line[start + 3] &&
    line[start + 4] &&
    !line[start + 5] &&
    line[start + 6];
  if (!pattern) return false;

  const hasLeadingLight =
    start >= 4 && !line[start - 1] && !line[start - 2] && !line[start - 3] && !line[start - 4];
  const hasTrailingLight =
    start + 10 < line.length &&
    !line[start + 7] &&
    !line[start + 8] &&
    !line[start + 9] &&
    !line[start + 10];
  return hasLeadingLight || hasTrailingLight;
}

function calculatePenalty(matrix: boolean[][]): number {
  const size = matrix.length;
  let penalty = 0;

  // Rule 1: runs of 5+ same-color modules in rows and columns
  for (let r = 0; r < size; r += 1) {
    let runColor = matrix[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c += 1) {
      if (matrix[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = matrix[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let c = 0; c < size; c += 1) {
    let runColor = matrix[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      if (matrix[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = matrix[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of the same color
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const color = matrix[r][c];
      if (color === matrix[r][c + 1] && color === matrix[r + 1][c] && color === matrix[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like patterns in rows and columns
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c <= size - 7; c += 1) {
      if (matchesFinderLikePattern(matrix[r], c)) {
        penalty += 40;
      }
    }
  }

  const colLine = new Array<boolean>(size);
  for (let c = 0; c < size; c += 1) {
    for (let r = 0; r < size; r += 1) {
      colLine[r] = matrix[r][c];
    }
    for (let r = 0; r <= size - 7; r += 1) {
      if (matchesFinderLikePattern(colLine, r)) {
        penalty += 40;
      }
    }
  }

  // Rule 4: balance of dark vs light modules
  let darkCount = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (matrix[r][c]) darkCount += 1;
    }
  }
  const total = size * size;
  const k = Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  penalty += k * 10;

  return penalty;
}

export function generateQrMatrix(text: string): boolean[][] {
  const payload = new TextEncoder().encode(text);
  const spec = selectVersion(payload.length);
  const size = 17 + spec.version * 4;

  const baseModules = createMatrix(size);
  const isFunction = createMatrix(size);
  drawFunctionPatterns(baseModules, isFunction, spec);

  const codewords = encodeCodewords(payload, spec);
  placeDataModules(baseModules, isFunction, codewords);

  let bestMatrix = applyMask(baseModules, isFunction, 0);
  let bestPenalty = calculatePenalty(bestMatrix);

  for (let mask = 1; mask < 8; mask += 1) {
    const candidate = applyMask(baseModules, isFunction, mask);
    const penalty = calculatePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMatrix = candidate;
    }
  }

  return bestMatrix;
}

export function qrMatrixToPath(matrix: boolean[][], margin = 4): string {
  const parts: string[] = [];
  for (let r = 0; r < matrix.length; r += 1) {
    const row = matrix[r];
    let c = 0;
    while (c < row.length) {
      if (!row[c]) {
        c += 1;
        continue;
      }
      const start = c;
      while (c < row.length && row[c]) {
        c += 1;
      }
      parts.push(`M${start + margin},${r + margin}h${c - start}v1h-${c - start}z`);
    }
  }
  return parts.join('');
}

export function renderQrSvg(text: string, options: QrSvgOptions = {}): string {
  const size = options.size ?? 240;
  const margin = options.margin ?? 4;
  const matrix = generateQrMatrix(text);
  const viewBoxSize = matrix.length + margin * 2;
  const pathData = qrMatrixToPath(matrix, margin);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${viewBoxSize} ${viewBoxSize}" shape-rendering="crispEdges" role="img" aria-label="二维码">`,
    `<rect width="${viewBoxSize}" height="${viewBoxSize}" fill="#ffffff"/>`,
    `<path d="${pathData}" fill="#101828"/>`,
    '</svg>'
  ].join('');
}
