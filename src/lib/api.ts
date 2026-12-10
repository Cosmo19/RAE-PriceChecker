// Product API: fetch a brand's products, look up price-list SKUs found under no
// brand, and turn products into the LD / L / A sets classify.js works with.
// The request goes to API_URL on the same server, which adds the credentials.

import { API_URL, API_INCLUDE, SKU_LOOKUP_BATCH, BRAND_CONCURRENCY, COLUMN_MAP, STATUS_SETS } from './config';
import { normaliseRows, cleanSku } from './normalise';
import type { BpSetKey, NormalisedFile, Product, SourceRow } from './types';

export class ApiError extends Error {}

interface ApiBody {
  response?: Product[];
  error?: Array<{ errorCode?: string; error: string }>;
}

/** One GET; returns the response array or throws ApiError with the API's own message. */
async function getProducts(params: Record<string, string>, signal?: AbortSignal, include: readonly string[] = API_INCLUDE): Promise<Product[]> {
  const qs = new URLSearchParams({ ...params, include: include.join(',') });
  let res: Response;
  try {
    res = await fetch(`${API_URL}?${qs}`, { signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(`Could not reach the server (${(err as Error).message}). Is "npm run dev" or "npm run preview" running?`);
  }
  let body: ApiBody | null = null;
  try {
    body = (await res.json()) as ApiBody;
  } catch {
    // not JSON: reported below
  }
  if (!res.ok || !body || body.error) {
    const msg = body?.error?.map((e) => e.error).join('; ');
    const hint = res.status === 403 ? ' The token needs staff access for cost prices and suppliers.' : '';
    throw new ApiError(`Product API error ${res.status}: ${msg || res.statusText || 'unexpected response'}.${hint}`);
  }
  if (!Array.isArray(body.response)) throw new ApiError('Product API returned no product list.');
  return body.response;
}

/** Every product of one brand. */
export function fetchBrandProducts(brand: string, { signal }: { signal?: AbortSignal } = {}): Promise<Product[]> {
  return getProducts({ brandName: brand }, signal);
}

type Progress = { signal?: AbortSignal; onProgress?: (done: number, total: number) => void };

/**
 * Every product whose `column` is one of `values`: one request per value, a few at a
 * time (one request per value, rather than the API's comma OR, so each can be counted).
 * Returns the products and how many each value returned.
 */
export async function fetchProductsBy(
  column: 'brandName' | 'primarySupplierName',
  values: readonly string[],
  { signal, onProgress }: Progress = {},
): Promise<{ products: Product[]; counts: Record<string, number> }> {
  const results: Product[][] = new Array(values.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < values.length) {
      const i = next++;
      results[i] = await getProducts({ [column]: values[i]! }, signal);
      onProgress?.(++done, values.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(BRAND_CONCURRENCY, values.length) }, worker));
  const counts: Record<string, number> = {};
  values.forEach((v, i) => (counts[v] = results[i]!.length));
  return { products: results.flat(), counts };
}

/** Every product of several brands, with how many each brand returned. */
export async function fetchBrandsProducts(brands: readonly string[], opts: Progress = {}): Promise<{ products: Product[]; perBrand: Record<string, number> }> {
  const { products, counts } = await fetchProductsBy('brandName', brands, opts);
  return { products, perBrand: counts };
}

const SUPPLIER_CACHE = 'price-compare:suppliers';

/**
 * The primary supplier names of all Live and Discontinued products, sorted. The API has
 * no supplier list, so this asks for that one column of every such product; the answer
 * is kept for the browser session.
 */
export async function fetchSupplierNames({ signal }: { signal?: AbortSignal } = {}): Promise<string[]> {
  try {
    const cached = sessionStorage.getItem(SUPPLIER_CACHE);
    if (cached) return JSON.parse(cached) as string[];
  } catch {
    // no sessionStorage (tests): fetch
  }
  const rows = await getProducts({ status: 'LIVE,DISCONTINUED' }, signal, ['primarySupplierName']);
  const names = [...new Set(rows.map((r) => String(r.primarySupplierName ?? '').trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' }),
  );
  try {
    sessionStorage.setItem(SUPPLIER_CACHE, JSON.stringify(names));
  } catch {
    // not cached: fine
  }
  return names;
}

/**
 * Products for the given SKUs, any brand, in batches.
 * SKUs containing "," or "%" are skipped: the API reads those as OR and wildcard.
 */
export async function fetchBySkus(
  skus: string[],
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
): Promise<{ products: Product[]; skipped: number }> {
  const usable = skus.filter((s) => !/[,%]/.test(s));
  const out: Product[] = [];
  for (let i = 0; i < usable.length; i += SKU_LOOKUP_BATCH) {
    onProgress?.(i, usable.length);
    out.push(...(await getProducts({ sku: usable.slice(i, i + SKU_LOOKUP_BATCH).join(',') }, signal)));
  }
  return { products: out, skipped: skus.length - usable.length };
}

/** Product name as shown: name, then option values ("Red, 60m"). */
export function itemName(p: Pick<Product, 'productName' | 'variant'>): string {
  const variant = p.variant ? String(p.variant).split(' || ').join(', ') : '';
  return variant ? `${p.productName} (${variant})` : p.productName ?? '';
}

/** Drop products that appear twice (same productId), e.g. from both requests. */
export function uniqueProducts(products: Product[]): Product[] {
  const seen = new Set<string | number>();
  return products.filter((p) => {
    const k = p.productId ?? `${p.sku}|${p.productName}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Price-list SKUs that are not among the products. */
export function unmatchedSkus(priceList: NormalisedFile, products: Array<Pick<Product, 'sku'>>): string[] {
  const known = new Set(products.map((p) => cleanSku(p.sku)));
  return [...priceList.records.keys()].filter((s) => !known.has(s));
}

const statusOf = (p: Pick<Product, 'status'>): string => String(p.status ?? '').trim().toUpperCase() || '(blank)';

/** Number of products per Brightpearl status. */
export function countStatuses(products: Array<Pick<Product, 'status'>>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const p of products) counts[statusOf(p)] = (counts[statusOf(p)] ?? 0) + 1;
  return counts;
}

/**
 * Products -> { LD, L, A } normalised files (see normaliseRows), plus any
 * Brightpearl status not in STATUS_SETS.
 */
export function productsToSets(products: Product[]): Record<BpSetKey, NormalisedFile> & { unknownStatuses: string[] } {
  const rows: Record<BpSetKey, SourceRow[]> = { LD: [], L: [], A: [] };
  const unknown = new Set<string>();
  products.forEach((p, i) => {
    const status = statusOf(p);
    let sets = STATUS_SETS[status];
    if (!sets) {
      unknown.add(status);
      sets = ['LD'];
    }
    const row: SourceRow = { ...p, itemName: itemName(p), __row: i + 1 };
    for (const s of sets) rows[s].push(row);
  });
  const files = {} as Record<BpSetKey, NormalisedFile>;
  for (const key of ['LD', 'L', 'A'] as const) files[key] = normaliseRows({ rows: rows[key] }, COLUMN_MAP.api);
  return { ...files, unknownStatuses: [...unknown] };
}
