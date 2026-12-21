import { describe, it, expect } from 'vitest';
import { skusToCsv, exportName } from '../src/lib/exportSkus';

describe('SKU export', () => {
  it('writes one "SKU" column, one SKU per row, quoting only where needed', () => {
    expect(skusToCsv(['BC095Z.50.OB', '012345', 'A,B', 'Say "x"', ' pad'])).toBe('SKU\r\nBC095Z.50.OB\r\n012345\r\n"A,B"\r\n"Say ""x"""\r\n" pad"\r\n');
    expect(skusToCsv([])).toBe('SKU\r\n');
  });

  it('names the file after the brands or suppliers and the date', () => {
    const d = new Date(2026, 11, 21);
    expect(exportName('Beal Petzl', d)).toBe('skus-beal-petzl-2026-12-21');
    expect(exportName('Black Diamond', d)).toBe('skus-black-diamond-2026-12-21');
    expect(exportName('', d)).toBe('skus-2026-12-21');
  });
});
