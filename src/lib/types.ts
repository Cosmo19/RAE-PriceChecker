// Shared data shapes. The pipeline is: parse -> normalise -> classify -> flags -> view rows.

/** The compared price fields. EUR cost is in euros; the rest are in pounds. */
export type PriceField = 'gbpCost' | 'eurCost' | 'landedCost' | 'listPrice' | 'retailPrice';

/** Fields read from the price list or the product API. */
export type FieldKey =
  | 'sku'
  | PriceField
  | 'productId'
  | 'itemName'
  | 'brand'
  | 'productType'
  | 'onHand'
  | 'bpStatus';

export type SourceKind = 'priceList' | 'api';

/** P = price list; LD = Live + Discontinued; L = Live; A = Archived. */
export type BpSetKey = 'LD' | 'L' | 'A';
export type SetKey = 'P' | BpSetKey;

// ---------- parsing ----------

/** A spreadsheet cell as parse.ts keeps it: the raw value and the text a person sees. */
export interface Cell {
  v: unknown;
  text: string;
}

/** A value normalise.ts can read: a parsed cell, or a plain value (API, tests). */
export type CellInput = Cell | string | number | boolean | null | undefined;

/** One row: header -> cell. `__row` is the 1-based spreadsheet row (or a running number). */
export type SourceRow = { __row?: number } & Record<string, unknown>;

export interface ParsedSheet {
  sheetName: string;
  sheetNames: string[];
  headerRow: number;
  headers: string[];
  rows: SourceRow[];
}

// ---------- normalising ----------

export type FieldValue = string | number | null;

export interface Mapping extends Partial<Record<FieldKey, string | null>> {}

export interface MapResult {
  mapping: Mapping;
  unmapped: FieldKey[];
  missingRequired: FieldKey[];
}

export interface DupInfo {
  count: number;
  pricesDiffer: boolean;
  rowNumbers: Array<number | null>;
}

export interface SkuRecord {
  sku: string;
  skuRaw: string;
  rowNumber: number | null;
  fields: Partial<Record<FieldKey, FieldValue>>;
  raw: Partial<Record<FieldKey, string>>;
  dup?: DupInfo;
}

export interface BrandCount {
  brand: string;
  count: number;
}

export interface NormalisedFile {
  records: Map<string, SkuRecord>;
  rowCount: number;
  blankSkus: number;
  duplicates: SkuRecord[];
  mappedPriceFields: PriceField[];
  brands: BrandCount[] | null;
}

/** Everything one comparison runs on. `brands` are the brands chosen for the run. */
export interface Files {
  P?: NormalisedFile | null;
  LD?: NormalisedFile | null;
  L?: NormalisedFile | null;
  A?: NormalisedFile | null;
  brands?: readonly string[] | null;
}

// ---------- product API ----------

/** One product as the API returns it. Prices arrive as strings ("73.8500000000"). */
export interface Product {
  productId: number;
  productName: string;
  variant: string | null;
  sku: string;
  costPrice?: string | number | null;
  eurCostPrice?: string | number | null;
  landedCostPrice?: string | number | null;
  listPrice?: string | number | null;
  retailPrice?: string | number | null;
  status?: string | null;
  brandName?: string | null;
  /** Only when asked for (staff only). */
  primarySupplierName?: string | null;
  productTypeName?: string | null;
  onHand?: string | number | null;
}

// ---------- classification ----------

export type Prices = Record<PriceField, number | null>;

export interface ClassifiedRow {
  sku: string;
  status: string;
  hidden: boolean;
  inP: boolean;
  inLD: boolean;
  inL: boolean;
  inA: boolean;
  bpState: string;
  bpSet: BpSetKey | null;
  bundle: boolean;
  productId: FieldValue;
  itemName: string;
  brand: string;
  productType: string;
  onHand: number | null;
  current: Prices;
  next: Prices;
  comparedFields: PriceField[];
  changedFields: PriceField[];
  duplicates: Record<SetKey, DupInfo | null>;
  skuRaw: string;
}

export interface ClassifyResult {
  rows: ClassifiedRow[];
  counts: Record<string, number>;
  split: boolean;
}

// ---------- flags ----------

export type Severity = 'error' | 'warn';

export interface Flag {
  flag: string;
  severity: Severity;
  detail: string;
}

export interface FlagOptions {
  amber: number;
  red: number;
  sellsBelowCost: boolean;
}

// ---------- table rows ----------

/** Per price field: current, new, £ difference and % change. */
export type PriceColumns = { [K in `${PriceField}_${'cur' | 'new' | 'diff' | 'pct'}`]: number | null };

/** One flat table row. */
export type ViewRow = ViewRowBase & PriceColumns;

export interface ViewRowBase {
  sku: string;
  status: string;
  hidden: boolean;
  bpState: string;
  itemName: string;
  productType: string;
  onHand: number | null;
  brand: string;
  changedFields: PriceField[];
  flags: Flag[];
  flagNames: string[];
  flagText: string;
  severity: Severity | null;
  severityRank: number;
  _src: ClassifiedRow;
}
