// Build normalised files from plain objects, without SheetJS or the API.
import { mapColumns, normaliseRows } from '../src/lib/normalise';
import { COLUMN_MAP } from '../src/lib/config';
import type { FieldKey, NormalisedFile, Product, SourceRow } from '../src/lib/types';

type Value = string | number | null | undefined;
type PriceListRow = Record<string, Value>;

interface Extra {
  /** EUR cost. The price list only gets a "Price (EURCOST)" column when this is given. */
  eur?: Value;
  land?: Value;
  list?: Value;
  retail?: Value;
  id?: number;
  name?: string;
  brand?: string;
  onHand?: number;
  status?: string;
}

/** rows: array of { header: value } using the real price-list headers. */
export function makeFile(
  kind: 'priceList',
  rows: PriceListRow[],
  overrides?: Partial<Record<FieldKey, string | null>>,
): NormalisedFile {
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const parsed = {
    headers,
    rows: rows.map((r, i) => {
      const row: SourceRow = { __row: i + 2 };
      for (const h of headers) row[h] = { v: r[h] ?? null, text: r[h] == null ? '' : String(r[h]) };
      return row;
    }),
  };
  const { mapping } = mapColumns(headers, kind, overrides);
  return normaliseRows(parsed, mapping);
}

export const pl = (sku: string, gbp: Value, extra: Extra = {}): PriceListRow => ({
  SKU: sku,
  'Price (GBPCOST)': gbp,
  ...('eur' in extra ? { 'Price (EURCOST)': extra.eur } : {}),
  'Price (LANDCOST)': extra.land ?? null,
  'Price (LIST)': extra.list ?? null,
  'Price (RETAIL)': extra.retail ?? null,
});

/** Brightpearl set (LD, L or A) from products shaped like the product API's response. */
export function makeBp(products: Product[]): NormalisedFile {
  return normaliseRows({ rows: products.map((p, i) => ({ ...p, itemName: p.productName, __row: i + 1 })) }, COLUMN_MAP.api);
}

/** A product as the API returns it; prices come back as strings. */
export const bp = (sku: string, gbp: Value, extra: Extra = {}): Product => ({
  productId: extra.id ?? 1,
  productName: extra.name ?? `Item ${sku}`,
  variant: null,
  sku,
  costPrice: gbp == null ? null : String(gbp),
  eurCostPrice: extra.eur == null ? null : String(extra.eur),
  landedCostPrice: extra.land == null ? null : String(extra.land),
  listPrice: extra.list == null ? null : String(extra.list),
  retailPrice: extra.retail == null ? null : String(extra.retail),
  status: extra.status ?? 'LIVE',
  brandName: extra.brand ?? 'Black Diamond',
  productTypeName: 'Hardware',
  onHand: extra.onHand ?? 0,
});
