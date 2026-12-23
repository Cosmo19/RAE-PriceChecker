import { describe, it, expect } from 'vitest';
import { cleanSku, cleanPrice, cleanNumber, mapColumns } from '../src/lib/normalise';
import { makeFile, pl, bp, makeBp } from './helpers';

describe('cleanSku', () => {
  it.each([
    ['  abc-123  ', 'ABC-123'],
    ['abc 123', 'ABC 123'],
    ['4240   x10', '4240 X10'],
    ['4240 X10', '4240 X10'],
    ["'012345", '012345'],
    ["  '  bd1234 ", 'BD1234'],
    ['012345', '012345'],
    ['', ''],
    ['   ', ''],
    [null, ''],
  ])('%j -> %j', (input, expected) => {
    expect(cleanSku(input)).toBe(expected);
  });

  it('uses the cell text, not the number', () => {
    expect(cleanSku({ v: 12345, text: '012345' })).toBe('012345');
  });
});

describe('cleanPrice', () => {
  it.each([
    ['£1,234.50', 1234.5],
    ['€ 12.345', 12.35],
    ['  19.999 ', 20],
    [12.345, 12.35],
    [1.005, 1.01],
    ['0', 0],
    [0, 0],
    ['-3.2', -3.2],
    ['--', null],
    ['N/A', null],
    ['', null],
    ['  ', null],
    [null, null],
    ['12abc', null],
  ])('%j -> %j', (input, expected) => {
    expect(cleanPrice(input)).toBe(expected);
  });

  it('prefers a stored number over its formatted text', () => {
    expect(cleanPrice({ v: 1234.5, text: '£1,234.50' })).toBe(1234.5);
    expect(cleanPrice({ v: '--', text: '--' })).toBe(null);
  });
});

describe('cleanNumber', () => {
  it('parses On hand and nulls non-numeric', () => {
    expect(cleanNumber('1,204')).toBe(1204);
    expect(cleanNumber(7)).toBe(7);
    expect(cleanNumber('n/a')).toBe(null);
    expect(cleanNumber('')).toBe(null);
  });
});

describe('mapColumns', () => {
  it('maps by exact header name', () => {
    const { mapping, missingRequired, unmapped } = mapColumns(
      ['SKU', 'Price (GBPCOST)', 'Price (LIST)', 'Price (EURCOST)'],
      'priceList',
    );
    expect(mapping.sku).toBe('SKU');
    expect(mapping.gbpCost).toBe('Price (GBPCOST)');
    expect(mapping.landedCost).toBe(null);
    expect(missingRequired).toEqual([]);
    expect(unmapped).toEqual(['landedCost', 'retailPrice']);
  });

  it('does not match near-miss headers', () => {
    const { mapping } = mapColumns(['sku', 'Price (gbpcost)'], 'priceList');
    expect(mapping.sku).toBe(null);
    expect(mapping.gbpCost).toBe(null);
  });

  it('reports a missing SKU header as required', () => {
    expect(mapColumns(['Code', 'Price (GBPCOST)'], 'priceList').missingRequired).toEqual(['sku']);
  });

  it('needs at least one cost column: GBP, EUR or both', () => {
    const missing = (...h: string[]) => mapColumns(['SKU', 'Price (LIST)', ...h], 'priceList').missingRequired;
    expect(missing('Price (GBPCOST)')).toEqual([]);
    expect(missing('Price (EURCOST)')).toEqual([]);
    expect(missing('Price (GBPCOST)', 'Price (EURCOST)')).toEqual([]);
    expect(missing()).toEqual(['gbpCost', 'eurCost']);
    expect(mapColumns(['SKU', 'Cost'], 'priceList', { eurCost: 'Cost' }).missingRequired).toEqual([]);
  });

  it('applies manual overrides', () => {
    const { mapping, missingRequired } = mapColumns(['Code', 'Price (GBPCOST)'], 'priceList', { sku: 'Code' });
    expect(mapping.sku).toBe('Code');
    expect(missingRequired).toEqual([]);
  });

  it('picks the named column when headers repeat (parse suffixes repeats)', () => {
    const { mapping } = mapColumns(['SKU', 'Length', 'Length (2)', 'Price (GBPCOST)'], 'priceList');
    expect(mapping.gbpCost).toBe('Price (GBPCOST)');
  });
});

describe('normaliseRows', () => {
  it('drops and counts blank SKUs', () => {
    const f = makeFile('priceList', [pl('A1', 1), pl('', 2), pl('   ', 3), pl('B2', 4)]);
    expect(f.blankSkus).toBe(2);
    expect([...f.records.keys()]).toEqual(['A1', 'B2']);
  });

  it('matches SKUs after cleaning and keeps the original for display', () => {
    const f = makeFile('priceList', [pl(" '4240  x10 ", 1)]);
    const rec = f.records.get('4240 X10')!;
    expect(rec).toBeTruthy();
    expect(rec.skuRaw).toBe(" '4240  x10 ");
  });

  it('keeps the first of duplicate SKUs and notes whether prices differ', () => {
    const f = makeFile('priceList', [pl('A1', 10), pl('a1 ', 10), pl('B2', 5), pl('B2', 6)]);
    expect(f.records.get('A1')!.fields.gbpCost).toBe(10);
    expect(f.records.get('A1')!.dup).toMatchObject({ count: 2, pricesDiffer: false });
    expect(f.records.get('B2')!.fields.gbpCost).toBe(5);
    expect(f.records.get('B2')!.dup).toMatchObject({ count: 2, pricesDiffer: true });
    expect(f.duplicates.map((r) => r.sku)).toEqual(['A1', 'B2']);
  });

  it('turns -- and blanks into null, keeps a real 0', () => {
    const f = makeFile('priceList', [pl('A1', '--', { list: 0, retail: '' })]);
    const r = f.records.get('A1')!.fields;
    expect(r.gbpCost).toBe(null);
    expect(r.listPrice).toBe(0);
    expect(r.retailPrice).toBe(null);
  });

  it('counts brands in a Brightpearl set', () => {
    const f = makeBp([bp('A', 1), bp('B', 1), bp('C', 1, { brand: 'Petzl' })]);
    expect(f.brands).toEqual([
      { brand: 'Black Diamond', count: 2 },
      { brand: 'Petzl', count: 1 },
    ]);
  });
});
