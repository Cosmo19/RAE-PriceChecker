// Column mappings, thresholds and bundle pattern. Edit here, not in the modules.

/** Upload slots, in order. `key` is the set name used by classify.js. */
export const SLOTS = [
  { id: 1, key: 'P', label: 'Incoming price list', required: true, kind: 'priceList' },
  { id: 2, key: 'LD', label: 'Brightpearl default export (Live + Discontinued)', required: true, kind: 'brightpearl' },
  { id: 3, key: 'L', label: 'Brightpearl Live only', required: false, kind: 'brightpearl' },
  { id: 4, key: 'A', label: 'Brightpearl Archived', required: false, kind: 'brightpearl' },
];

/** The four compared price fields, in display order. */
export const PRICE_FIELDS = ['gbpCost', 'landedCost', 'listPrice', 'retailPrice'];

export const FIELD_LABELS = {
  sku: 'SKU',
  gbpCost: 'Cost',
  landedCost: 'Landed',
  listPrice: 'List',
  retailPrice: 'Retail',
  eurCost: 'EUR cost',
  productId: 'Product ID',
  itemName: 'Product name',
  brand: 'Brand',
  productType: 'Product type',
  onHand: 'On hand',
};

/**
 * Field -> exact header name, per file kind. Matching is by exact header
 * (after trimming), never by column position.
 * `required` fields block a slot until mapped; the others show a mapping
 * dropdown when missing but do not block.
 */
export const COLUMN_MAP = {
  priceList: {
    sku: 'SKU',
    gbpCost: 'Price (GBPCOST)',
    landedCost: 'Price (LANDCOST)',
    listPrice: 'Price (LIST)',
    retailPrice: 'Price (RETAIL)',
    eurCost: 'Price (EURCOST)', // read but ignored in v1
  },
  brightpearl: {
    sku: 'SKU',
    gbpCost: 'GBP Cost',
    landedCost: 'Landed GBP Cost',
    listPrice: 'List Price',
    retailPrice: 'Retail price',
    productId: 'Product ID',
    itemName: 'Item name',
    brand: 'Brand',
    productType: 'Product type',
    onHand: 'On hand',
  },
};

export const REQUIRED_FIELDS = {
  priceList: ['sku'],
  brightpearl: ['sku'],
};

/** Fields offered a mapping dropdown when their header is missing. */
export const MAPPABLE_FIELDS = {
  priceList: ['sku', ...PRICE_FIELDS],
  brightpearl: ['sku', ...PRICE_FIELDS, 'productId', 'itemName', 'brand', 'productType', 'onHand'],
};

export const PRICE_KIND_FIELDS = new Set([...PRICE_FIELDS, 'eurCost']);
export const NUMBER_KIND_FIELDS = new Set(['onHand']);

/** Header cell that marks the sheet and row to read. */
export const SKU_HEADER = 'SKU';

/**
 * Bundle SKUs end in " X<n>", e.g. "4240 X10".
 * Open item in SPEC: confirm this is the only bundle pattern across brands.
 */
export const BUNDLE_PATTERN = /\sX\d+$/;

/** Filename hints for auto-suggesting a slot. Checked in order. */
export const FILENAME_HINTS = [
  { test: (n) => n.includes('live') && n.includes('discontinued'), slot: 2 },
  { test: (n) => n.includes('archived') || n.includes('archive'), slot: 4 },
  { test: (n) => n.includes('discontinued'), slot: 2 },
  { test: (n) => n.includes('live'), slot: 3 },
  { test: (n) => n.includes('price'), slot: 1 },
];

/** Flag thresholds (phase 2). Percent. */
export const THRESHOLDS = { amber: 5, red: 10 };
