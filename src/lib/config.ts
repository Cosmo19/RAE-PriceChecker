// Column mappings, thresholds and bundle pattern. Edit here, not in the modules.

import type { BpSetKey, FieldKey, Mapping, PriceField, SourceKind } from './types';

/** The compared price fields, in display order. */
export const PRICE_FIELDS: readonly PriceField[] = ['gbpCost', 'eurCost', 'landedCost', 'listPrice', 'retailPrice'];

/** Currency symbol of each price field: EUR cost is in euros, the rest in pounds. */
export const CURRENCY: Record<PriceField, '£' | '€'> = {
  gbpCost: '£',
  eurCost: '€',
  landedCost: '£',
  listPrice: '£',
  retailPrice: '£',
};

/** An amount with its currency: "£12.50", or signed "+£1.20" / "−€0.80". */
export function formatMoney(f: PriceField, v: number, signed = false): string {
  const abs = `${CURRENCY[f]}${Math.abs(v).toFixed(2)}`;
  if (signed) return v === 0 ? abs : `${v > 0 ? '+' : '−'}${abs}`;
  return v < 0 ? `−${abs}` : abs;
}

export const FIELD_LABELS: Record<Exclude<FieldKey, 'bpStatus'>, string> = {
  sku: 'SKU',
  gbpCost: 'GBP Cost',
  eurCost: 'EUR Cost',
  landedCost: 'Landed',
  listPrice: 'List',
  retailPrice: 'Retail',
  productId: 'Product ID',
  itemName: 'Product name',
  brand: 'Brand',
  productType: 'Product type',
  onHand: 'On hand',
};

/**
 * Field -> exact header name (price list) or API field name (api). Matching is
 * by exact header (after trimming), never by column position.
 */
export const COLUMN_MAP = {
  priceList: {
    sku: 'SKU',
    gbpCost: 'Price (GBPCOST)',
    landedCost: 'Price (LANDCOST)',
    listPrice: 'Price (LIST)',
    retailPrice: 'Price (RETAIL)',
    eurCost: 'Price (EURCOST)',
  },
  // Product API fields (see API_INCLUDE). itemName is built from productName and variant in api.ts.
  api: {
    sku: 'sku',
    gbpCost: 'costPrice',
    eurCost: 'eurCostPrice',
    landedCost: 'landedCostPrice',
    listPrice: 'listPrice',
    retailPrice: 'retailPrice',
    productId: 'productId',
    itemName: 'itemName',
    brand: 'brandName',
    productType: 'productTypeName',
    onHand: 'onHand',
    bpStatus: 'status',
  },
} satisfies Record<SourceKind, Mapping>;

/** Fields that block the price list until mapped. */
export const REQUIRED_FIELDS: Record<SourceKind, FieldKey[]> = {
  priceList: ['sku'],
  api: ['sku'],
};

/** The cost prices. A price list needs at least one of them; either may be missing. */
export const COST_FIELDS: readonly PriceField[] = ['gbpCost', 'eurCost'];

/** Price-list fields offered a mapping dropdown when their header is missing. */
export const MAPPABLE_FIELDS: FieldKey[] = ['sku', ...PRICE_FIELDS];

export const PRICE_KIND_FIELDS: ReadonlySet<FieldKey> = new Set<FieldKey>(PRICE_FIELDS);
export const NUMBER_KIND_FIELDS: ReadonlySet<FieldKey> = new Set<FieldKey>(['onHand']);

/** Header cell that marks the sheet and row to read. */
export const SKU_HEADER = 'SKU';

/**
 * Bundle SKUs end in " X<n>", e.g. "4240 X10".
 * Open item in SPEC: confirm this is the only bundle pattern across brands.
 */
export const BUNDLE_PATTERN = /\sX\d+$/;

/** Default flag thresholds, in percent. */
export const THRESHOLDS = { amber: 5, red: 10 };

/** Product API: fetched through the dev/preview server, which adds the credentials (server/product-api.ts). */
export const API_URL = 'api/product';

/** Columns asked for on top of productId, productName and variant. costPrice, eurCostPrice and landedCostPrice need a staff token. */
export const API_INCLUDE = ['sku', 'costPrice', 'eurCostPrice', 'landedCostPrice', 'listPrice', 'retailPrice', 'status', 'brandName', 'productTypeName', 'onHand'];

/** Price-list SKUs not found under the chosen brand are looked up by SKU, this many per request. */
export const SKU_LOOKUP_BATCH = 100;
/** Brand requests sent at once when several brands are chosen. */
export const BRAND_CONCURRENCY = 4;

/**
 * Brightpearl product status -> the sets classify.ts works with:
 * LD = Live + Discontinued, L = Live, A = Archived. Unknown statuses count as LD
 * (so they show as Discontinued) and are reported.
 */
export const STATUS_SETS: Record<string, BpSetKey[]> = {
  LIVE: ['LD', 'L'],
  DISCONTINUED: ['LD'],
  ARCHIVED: ['A'],
};
