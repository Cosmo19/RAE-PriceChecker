// Build normalised files from plain objects, without SheetJS or the API.
import { mapColumns, normaliseRows } from '../src/normalise.js';
import { COLUMN_MAP } from '../src/config.js';

/** rows: array of { header: value } using the real price-list headers. */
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

/** Brightpearl set (LD, L or A) from products shaped like the product API's response. */
export function makeBp(products) {
  return normaliseRows({ rows: products.map((p, i) => ({ ...p, itemName: p.productName, __row: i + 1 })) }, COLUMN_MAP.api);
}

/** A product as the API returns it; prices come back as strings. */
export const bp = (sku, gbp, extra = {}) => ({
  productId: extra.id ?? 1,
  productName: extra.name ?? `Item ${sku}`,
  variant: null,
  sku,
  costPrice: gbp == null ? null : String(gbp),
  landedCostPrice: extra.land == null ? null : String(extra.land),
  listPrice: extra.list == null ? null : String(extra.list),
  retailPrice: extra.retail == null ? null : String(extra.retail),
  status: extra.status ?? 'LIVE',
  brandName: extra.brand ?? 'Black Diamond',
  productTypeName: 'Hardware',
  onHand: extra.onHand ?? 0,
});
