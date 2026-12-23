// SKU and price cleaning, column mapping and de-duplication.
// Pure functions: no DOM, no SheetJS.

import {
  COLUMN_MAP,
  REQUIRED_FIELDS,
  COST_FIELDS,
  MAPPABLE_FIELDS,
  PRICE_FIELDS,
  PRICE_KIND_FIELDS,
  NUMBER_KIND_FIELDS,
} from './config';
import { fixText } from './fixText';
import type { CellInput, FieldKey, FieldValue, MapResult, Mapping, NormalisedFile, PriceField, SkuRecord, SourceRow, BrandCount } from './types';

const NBSP = /[   ]/g;

/** Text form of a parsed cell, or of a plain value (tests, CSV). */
function cellText(cell: unknown): string {
  if (cell == null) return '';
  if (typeof cell === 'object') {
    const c = cell as { text?: string; v?: unknown };
    return c.text ?? (c.v == null ? '' : String(c.v));
  }
  return String(cell);
}

/** Raw value of a parsed cell: a number if the sheet stored one, else text. */
function cellValue(cell: unknown): string | number | null {
  if (cell == null) return null;
  if (typeof cell === 'object') {
    const v = (cell as { v?: unknown }).v;
    return typeof v === 'number' ? v : cellText(cell);
  }
  return typeof cell === 'number' ? cell : String(cell);
}

/**
 * Clean a SKU for matching. Takes the cell's text (parse.ts never lets a
 * numeric SKU lose leading zeros or turn into 1.23E+11).
 * Returns '' for a blank SKU.
 */
export function cleanSku(value: CellInput | unknown): string {
  let s = cellText(value).replace(NBSP, ' ').trim();
  if (s.startsWith("'")) s = s.slice(1).trim();
  return s.replace(/\s+/g, ' ').toUpperCase();
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON * Math.sign(n)) * 100) / 100;
}

/** Number parsing shared by prices and other numeric fields; null if not numeric. */
function parseNumber(value: unknown, { currency }: { currency: boolean }): number | null {
  const v = cellValue(value);
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).replace(NBSP, ' ').trim();
  if (currency) s = s.replace(/[£€]/g, '');
  s = s.replace(/,/g, '').replace(/\s+/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  return Number(s);
}

/** Clean a price: strip £ € and thousands commas, round to 2 dp. Blank or non-numeric → null; 0 stays 0. */
export function cleanPrice(value: unknown): number | null {
  const n = parseNumber(value, { currency: true });
  return n == null ? null : round2(n);
}

/** Clean a non-price number (On hand). Non-numeric → null. */
export function cleanNumber(value: unknown): number | null {
  return parseNumber(value, { currency: false });
}

/**
 * Map price-list fields to headers by exact name.
 * @param headers headers as parsed (trimmed, duplicates suffixed " (2)")
 * @param overrides user choices from the mapping dropdowns (null = "not in file")
 */
export function mapColumns(
  headers: string[],
  kind: 'priceList' = 'priceList',
  overrides: Partial<Record<FieldKey, string | null>> = {},
): MapResult {
  const defaults: Mapping = COLUMN_MAP[kind];
  const present = new Set(headers);
  const mapping: Mapping = {};
  for (const [field, header] of Object.entries(defaults) as Array<[FieldKey, string]>) {
    if (Object.prototype.hasOwnProperty.call(overrides, field)) {
      const o = overrides[field];
      mapping[field] = o && present.has(o) ? o : null;
    } else {
      mapping[field] = present.has(header) ? header : null;
    }
  }
  const unmapped = MAPPABLE_FIELDS.filter((f) => !mapping[f]);
  const missingRequired = REQUIRED_FIELDS[kind].filter((f) => !mapping[f]);
  // One cost (GBP or EUR) is enough; with neither, either would do, so both are listed.
  if (COST_FIELDS.every((f) => !mapping[f])) missingRequired.push(...COST_FIELDS);
  return { mapping, unmapped, missingRequired };
}

function readField(field: FieldKey, cell: unknown): FieldValue {
  if (PRICE_KIND_FIELDS.has(field)) return cleanPrice(cell);
  if (NUMBER_KIND_FIELDS.has(field)) return cleanNumber(cell);
  return fixText(cellText(cell)).replace(NBSP, ' ').trim();
}

function samePrices(a: SkuRecord, b: SkuRecord, fields: PriceField[]): boolean {
  return fields.every((f) => a.fields[f] === b.fields[f]);
}

/**
 * Turn rows into records keyed by cleaned SKU.
 * Blank SKUs are dropped and counted. A repeated SKU keeps its first row;
 * the record notes how many rows shared the SKU and whether their prices differ.
 *
 * @param parsed output of parse.ts, or product API rows
 * @param mapping field -> header (or API field name)
 */
export function normaliseRows(parsed: { rows: SourceRow[] }, mapping: Mapping): NormalisedFile {
  const records = new Map<string, SkuRecord>();
  let blankSkus = 0;
  const pricedFields = PRICE_FIELDS.filter((f) => mapping[f]);

  for (const row of parsed.rows) {
    const skuCell = mapping.sku ? row[mapping.sku] : null;
    const sku = cleanSku(skuCell);
    if (!sku) {
      blankSkus++;
      continue;
    }
    const rec: SkuRecord = { sku, skuRaw: cellText(skuCell), rowNumber: row.__row ?? null, fields: {}, raw: {} };
    for (const [field, header] of Object.entries(mapping) as Array<[FieldKey, string | null]>) {
      if (field === 'sku') continue;
      const cell = header ? row[header] : null;
      rec.fields[field] = header ? readField(field, cell) : null;
      rec.raw[field] = header ? cellText(cell) : '';
    }
    // One cost is enough: a cost of 0 beside a real one is a missing cost, not a price of 0.
    if (COST_FIELDS.some((f) => Number(rec.fields[f] ?? 0) > 0)) {
      for (const f of COST_FIELDS) if (rec.fields[f] === 0) rec.fields[f] = null;
    }

    const first = records.get(sku);
    if (first) {
      first.dup ??= { count: 1, pricesDiffer: false, rowNumbers: [first.rowNumber] };
      first.dup.count++;
      first.dup.rowNumbers.push(rec.rowNumber);
      if (!samePrices(first, rec, pricedFields)) first.dup.pricesDiffer = true;
    } else {
      records.set(sku, rec);
    }
  }

  const duplicates = [...records.values()].filter((r) => r.dup);
  return {
    records,
    rowCount: parsed.rows.length,
    blankSkus,
    duplicates,
    mappedPriceFields: pricedFields,
    brands: mapping.brand ? brandCounts(records) : null,
  };
}

function brandCounts(records: Map<string, SkuRecord>): BrandCount[] {
  const counts = new Map<string, number>();
  for (const r of records.values()) {
    const b = String(r.fields.brand || '(blank)');
    counts.set(b, (counts.get(b) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([brand, count]) => ({ brand, count }));
}
