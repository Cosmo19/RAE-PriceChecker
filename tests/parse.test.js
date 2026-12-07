import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';
import { parseFile, uniqueHeaders } from '../src/parse.js';
import { mapColumns, normaliseRows } from '../src/normalise.js';

/** Write a workbook to bytes and parse it back, as the browser would. */
function roundTrip(wb, bookType = 'biff8') {
  const out = XLSX.write(wb, { bookType, type: 'array' });
  return parseFile(new Uint8Array(out));
}

function bookWith(sheets) {
  const wb = XLSX.utils.book_new();
  for (const [name, ws] of sheets) XLSX.utils.book_append_sheet(wb, ws, name);
  return wb;
}

describe('parse: sheet and header detection', () => {
  const notes = XLSX.utils.aoa_to_sheet([['How to fill this in'], ['Prices ex-VAT']]);
  const data = XLSX.utils.aoa_to_sheet([
    ['Black Diamond SS27'],
    [],
    ['SKU', 'Price (GBPCOST)', 'Length', 'Length'],
    ['BD1', 10.5, 1, 2],
    [],
    ['BD2', '--', 3, 4],
  ]);

  for (const bookType of ['biff8', 'xlsx']) {
    it(`picks the first sheet with a SKU header, not the first sheet (${bookType})`, () => {
      const p = roundTrip(bookWith([['Notes', notes], ['Column headers', data]]), bookType);
      expect(p.sheetName).toBe('Column headers');
      expect(p.headerRow).toBe(3);
      expect(p.headers).toEqual(['SKU', 'Price (GBPCOST)', 'Length', 'Length (2)']);
      expect(p.rows.map((r) => r.__row)).toEqual([4, 6]); // empty row 5 skipped
      expect(p.rows[0]['Length (2)'].v).toBe(2);
      expect(p.rows[1]['Price (GBPCOST)'].text).toBe('--');
    });
  }

  it('throws a clear error when no sheet has a SKU header', () => {
    expect(() => roundTrip(bookWith([['Notes', notes]]))).toThrow(/No sheet has a "SKU" header/);
  });
});

describe('parse: SKUs are read as text', () => {
  const ws = XLSX.utils.aoa_to_sheet([['SKU', 'GBP Cost'], [12345, 1], [123456789012, 2], ['4240 X10', 3]]);
  ws.A2.z = '000000'; // Excel shows 012345
  const p = roundTrip(bookWith([['Products', ws]]));

  it('keeps leading zeros shown by a number format', () => {
    expect(p.rows[0].SKU.text).toBe('012345');
  });
  it('never turns a long numeric SKU into 1.23E+11', () => {
    expect(p.rows[1].SKU.text).toBe('123456789012');
  });
  it('keeps internal spaces', () => {
    expect(p.rows[2].SKU.text).toBe('4240 X10');
  });
});

describe('parse: CSV', () => {
  const csv = 'SKU,Price (GBPCOST),Price (LIST)\n012345,--,"£1,234.50"\n,1,2\n 4240  x10 ,0,N/A\n';
  const p = parseFile(new TextEncoder().encode(csv));
  const { mapping } = mapColumns(p.headers, 'priceList');
  const f = normaliseRows(p, mapping);

  it('keeps CSV values as text so leading zeros survive', () => {
    expect(p.rows[0].SKU.text).toBe('012345');
    expect([...f.records.keys()]).toEqual(['012345', '4240 X10']);
  });
  it('cleans prices and counts the blank SKU', () => {
    expect(f.records.get('012345').fields).toMatchObject({ gbpCost: null, listPrice: 1234.5 });
    expect(f.records.get('4240 X10').fields).toMatchObject({ gbpCost: 0, listPrice: null });
    expect(f.blankSkus).toBe(1);
  });
});

describe('uniqueHeaders', () => {
  it('suffixes repeats and trims', () => {
    expect(uniqueHeaders([' SKU ', 'Length', 'Volume', 'Length', 'Volume', 'Length', ''])).toEqual([
      'SKU', 'Length', 'Volume', 'Length (2)', 'Volume (2)', 'Length (3)', '',
    ]);
  });
});

// The two sample files named in SPEC.md. Skipped until they are placed in tests/fixtures/.
const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const read = (name) => parseFile(new Uint8Array(readFileSync(fixture(name))));

describe.skipIf(!existsSync(fixture('PRODUCT_LIST.xls')))('fixture: PRODUCT_LIST.xls (Brightpearl export)', () => {
  it('parses and maps every Brightpearl column by name', () => {
    const p = read('PRODUCT_LIST.xls');
    const { unmapped, missingRequired } = mapColumns(p.headers, 'brightpearl');
    expect(missingRequired).toEqual([]);
    expect(unmapped).toEqual([]);
  });
});

describe.skipIf(!existsSync(fixture('SKU_-__Prices_2.xls')))('fixture: SKU_-__Prices_2.xls (price list template)', () => {
  it('finds the "Column headers" sheet and maps the price columns', () => {
    const p = read('SKU_-__Prices_2.xls');
    expect(p.sheetName).toBe('Column headers');
    const { missingRequired, unmapped } = mapColumns(p.headers, 'priceList');
    expect(missingRequired).toEqual([]);
    expect(unmapped).toEqual([]);
  });
});

describe('parse: text encodings', () => {
  it('reads a Windows-1252 CSV pound sign', () => {
    const bytes = new Uint8Array([...new TextEncoder().encode('SKU,Price (LIST)\n1,'), 0xa3, ...new TextEncoder().encode('9.99\n')]);
    expect(parseFile(bytes).rows[0]['Price (LIST)'].text).toBe('£9.99');
  });
  it('strips a UTF-8 byte-order mark from the first header', () => {
    expect(parseFile(new TextEncoder().encode('﻿SKU,X\nA,1\n')).headers[0]).toBe('SKU');
  });
});
