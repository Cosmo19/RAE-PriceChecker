// SKU and price cleaning, column mapping and de-duplication.
// Pure functions: no DOM, no SheetJS.

import {
  COLUMN_MAP,
  REQUIRED_FIELDS,
  MAPPABLE_FIELDS,
  PRICE_FIELDS,
  PRICE_KIND_FIELDS,
  NUMBER_KIND_FIELDS,
} from './config.js';

const NBSP = /[   ]/g;

/** Text form of a parsed cell, or of a plain value (tests, CSV). */
function cellText(cell) {
  if (cell == null) return '';
  if (typeof cell === 'object') return cell.text ?? (cell.v == null ? '' : String(cell.v));
  return String(cell);
}

/** Raw value of a parsed cell: a number if the sheet stored one, else text. */
function cellValue(cell) {
  if (cell == null) return null;
  if (typeof cell === 'object') return typeof cell.v === 'number' ? cell.v : cellText(cell);
  return cell;
}

/**
 * Clean a SKU for matching. Takes the cell's text (parse.js never lets a
 * numeric SKU lose leading zeros or turn into 1.23E+11).
 * Returns '' for a blank SKU.
 */
export function cleanSku(value) {
  let s = cellText(value).replace(NBSP, ' ').trim();
  if (s.startsWith("'")) s = s.slice(1).trim();
  return s.replace(/\s+/g, ' ').toUpperCase();
}

export function round2(n) {
  return Math.round((n + Number.EPSILON * Math.sign(n)) * 100) / 100;
}

/** Number parsing shared by prices and other numeric fields; null if not numeric. */
function parseNumber(value, { currency }) {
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
export function cleanPrice(value) {
  const n = parseNumber(value, { currency: true });
  return n == null ? null : round2(n);
}

/** Clean a non-price number (On hand). Non-numeric → null. */
export function cleanNumber(value) {
  return parseNumber(value, { currency: false });
}

/**
 * Map fields to headers by exact name.
 * @param {string[]} headers headers as parsed (trimmed, duplicates suffixed " (2)")
 * @param {'priceList'|'brightpearl'} kind
 * @param {Object<string,string|null>} overrides user choices from the mapping dropdowns
 */
export function mapColumns(headers, kind, overrides = {}) {
  const defaults = COLUMN_MAP[kind];
  const present = new Set(headers);
  const mapping = {};
  for (const [field, header] of Object.entries(defaults)) {
    if (Object.prototype.hasOwnProperty.call(overrides, field)) {
      const o = overrides[field];
      mapping[field] = o && present.has(o) ? o : null;
    } else {
      mapping[field] = present.has(header) ? header : null;
    }
  }
  const unmapped = MAPPABLE_FIELDS[kind].filter((f) => !mapping[f]);
  const missingRequired = REQUIRED_FIELDS[kind].filter((f) => !mapping[f]);
  return { mapping, unmapped, missingRequired };
}

function readField(field, cell) {
  if (PRICE_KIND_FIELDS.has(field)) return cleanPrice(cell);
  if (NUMBER_KIND_FIELDS.has(field)) return cleanNumber(cell);
  return cellText(cell).replace(NBSP, ' ').trim();
}

function samePrices(a, b, fields) {
  return fields.every((f) => a.fields[f] === b.fields[f]);
}

/**
 * Turn parsed rows into records keyed by cleaned SKU.
 * Blank SKUs are dropped and counted. A repeated SKU keeps its first row;
 * the record notes how many rows shared the SKU and whether their prices differ.
 *
 * @param {{rows: Array<Object>}} parsed output of parse.js (or hand-built rows)
 * @param {Object<string,string|null>} mapping field -> header, from mapColumns
 */
export function normaliseRows(parsed, mapping) {
  const records = new Map();
  let blankSkus = 0;
  const pricedFields = PRICE_FIELDS.filter((f) => mapping[f]);

  for (const row of parsed.rows) {
    const skuCell = mapping.sku ? row[mapping.sku] : null;
    const sku = cleanSku(skuCell);
    if (!sku) {
      blankSkus++;
      continue;
    }
    const rec = { sku, skuRaw: cellText(skuCell), rowNumber: row.__row ?? null, fields: {}, raw: {} };
    for (const [field, header] of Object.entries(mapping)) {
      if (field === 'sku') continue;
      const cell = header ? row[header] : null;
      rec.fields[field] = header ? readField(field, cell) : null;
      rec.raw[field] = header ? cellText(cell) : '';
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

function brandCounts(records) {
  const counts = new Map();
  for (const r of records.values()) {
    const b = r.fields.brand || '(blank)';
    counts.set(b, (counts.get(b) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([brand, count]) => ({ brand, count }));
}
