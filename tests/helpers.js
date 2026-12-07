// Build normalised files from plain objects, without SheetJS.
import { mapColumns, normaliseRows } from '../src/normalise.js';

/** rows: array of { header: value } using the real export headers. */
export function makeFile(kind, rows, overrides) {
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const parsed = {
    headers,
    rows: rows.map((r, i) => {
      const row = { __row: i + 2 };
      for (const h of headers) row[h] = { v: r[h] ?? null, text: r[h] == null ? '' : String(r[h]) };
      return row;
    }),
  };
  const { mapping } = mapColumns(headers, kind, overrides);
  return normaliseRows(parsed, mapping);
}

export const pl = (sku, gbp, extra = {}) => ({
  SKU: sku,
  'Price (GBPCOST)': gbp,
  'Price (LANDCOST)': extra.land ?? null,
  'Price (LIST)': extra.list ?? null,
  'Price (RETAIL)': extra.retail ?? null,
});

export const bp = (sku, gbp, extra = {}) => ({
  SKU: sku,
  'Product ID': extra.id ?? 1,
  'Item name': extra.name ?? `Item ${sku}`,
  Brand: extra.brand ?? 'Black Diamond',
  'Product type': 'Hardware',
  'On hand': extra.onHand ?? 0,
  'GBP Cost': gbp,
  'Landed GBP Cost': extra.land ?? null,
  'List Price': extra.list ?? null,
  'Retail price': extra.retail ?? null,
});
