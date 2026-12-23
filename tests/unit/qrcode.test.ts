import { describe, expect, it } from 'vitest';
import { generateQrMatrix, renderQrSvg } from '@/lib/qrcode';

const EXPECTED_FINDER = [
  '1111111',
  '1000001',
  '1011101',
  '1011101',
  '1011101',
  '1000001',
  '1111111'
];

function extractBlock(matrix: boolean[][], top: number, left: number, size: number): string[] {
  const rows: string[] = [];
  for (let r = 0; r < size; r += 1) {
    rows.push(
      matrix[top + r]
        .slice(left, left + size)
        .map((cell) => (cell ? '1' : '0'))
        .join('')
    );
  }
  return rows;
}

describe('qrcode', () => {
  it('selects the minimum QR version dimension from v1 through v10', () => {
    const cases: Array<[number, number]> = [
      [14, 21],
      [15, 25],
      [26, 25],
      [27, 29],
      [42, 29],
      [43, 33],
      [62, 33],
      [63, 37],
      [84, 37],
      [85, 41],
      [106, 41],
      [107, 45],
      [122, 45],
      [123, 49],
      [152, 49],
      [153, 53],
      [180, 53],
      [181, 57],
      [213, 57]
    ];

    for (const [byteLen, expectedSize] of cases) {
      const matrix = generateQrMatrix('a'.repeat(byteLen));
      expect(matrix).toHaveLength(expectedSize);
      expect(matrix.every((row) => row.length === expectedSize)).toBe(true);
    }
  });

  it('draws standard 7x7 finder patterns, separators, timing patterns, and dark module', () => {
    const matrix = generateQrMatrix('https://example.com/f/demo');
    const size = matrix.length;

    expect(extractBlock(matrix, 0, 0, 7)).toEqual(EXPECTED_FINDER);
    expect(extractBlock(matrix, 0, size - 7, 7)).toEqual(EXPECTED_FINDER);
    expect(extractBlock(matrix, size - 7, 0, 7)).toEqual(EXPECTED_FINDER);

    // Separators around top-left finder
    for (let i = 0; i <= 7; i += 1) {
      expect(matrix[7][i]).toBe(false);
      expect(matrix[i][7]).toBe(false);
    }

    // Timing patterns between separators
    for (let i = 8; i <= size - 9; i += 1) {
      expect(matrix[6][i]).toBe(i % 2 === 0);
      expect(matrix[i][6]).toBe(i % 2 === 0);
    }

    // Mandatory dark module
    expect(matrix[size - 8][8]).toBe(true);
  });

  it('writes consistent BCH(15,5) Level M format bits masked with 0x5412', () => {
    const validLevelMFormatCodes = new Set([
      0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0
    ]);

    for (const sample of ['hello', 'https://wenjuan.example.com/f/abc123456', 'a'.repeat(150)]) {
      const matrix = generateQrMatrix(sample);
      const size = matrix.length;

      let copy1 = 0;
      for (let i = 0; i <= 5; i += 1) copy1 = (copy1 << 1) | (matrix[8][i] ? 1 : 0);
      copy1 = (copy1 << 1) | (matrix[8][7] ? 1 : 0);
      copy1 = (copy1 << 1) | (matrix[8][8] ? 1 : 0);
      copy1 = (copy1 << 1) | (matrix[7][8] ? 1 : 0);
      for (let i = 5; i >= 0; i -= 1) copy1 = (copy1 << 1) | (matrix[i][8] ? 1 : 0);

      let copy2 = 0;
      for (let i = 0; i < 7; i += 1) copy2 = (copy2 << 1) | (matrix[size - 1 - i][8] ? 1 : 0);
      for (let i = 0; i < 8; i += 1) copy2 = (copy2 << 1) | (matrix[8][size - 8 + i] ? 1 : 0);

      expect(copy1).toBe(copy2);
      expect(validLevelMFormatCodes.has(copy1)).toBe(true);
    }
  });

  it('includes valid version info for v7 and alignment pattern for v2', () => {
    const v2 = generateQrMatrix('https://example.com/ab');
    expect(v2).toHaveLength(25);
    expect(extractBlock(v2, 16, 16, 5)).toEqual([
      '11111',
      '10001',
      '10101',
      '10001',
      '11111'
    ]);

    const v7 = generateQrMatrix('x'.repeat(110));
    expect(v7).toHaveLength(45);
    let versionBits = 0;
    for (let i = 17; i >= 0; i -= 1) {
      const r = Math.floor(i / 3);
      const c = 45 - 11 + (i % 3);
      versionBits = (versionBits << 1) | (v7[r][c] ? 1 : 0);
    }
    expect(versionBits).toBe(0x07c94);
  });

  it('renders valid SVG output including for long URLs and UTF-8 strings', () => {
    const longUrl = `https://survey.example.com/f/survey-2026-launch?channel=wechat&source=poster&campaign=${'x'.repeat(80)}`;
    expect(new TextEncoder().encode(longUrl).length).toBeGreaterThanOrEqual(150);

    const matrix = generateQrMatrix(longUrl);
    const expectedViewBox = matrix.length + 8;
    const svg = renderQrSvg(longUrl, { size: 256, margin: 4 });
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('width="256" height="256"');
    expect(svg).toContain(`viewBox="0 0 ${expectedViewBox} ${expectedViewBox}"`);
    expect(svg).toContain('<rect ');
    expect(svg).toContain('<path d="M');
    expect(svg).toContain('</svg>');

    const chineseSvg = renderQrSvg('https://example.com/问卷');
    expect(chineseSvg.startsWith('<svg')).toBe(true);
    expect(chineseSvg.endsWith('</svg>')).toBe(true);
  });

  it('throws when payload exceeds supported version 10 M capacity', () => {
    expect(() => generateQrMatrix('x'.repeat(214))).toThrow(RangeError);
  });
});
