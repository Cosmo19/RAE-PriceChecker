// Product API: fetch a brand's products, look up price-list SKUs found under no
// brand, and turn products into the LD / L / A sets classify.js works with.
// The request goes to API_URL on the same server, which adds the credentials.

import { API_URL, API_INCLUDE, SKU_LOOKUP_BATCH, COLUMN_MAP, STATUS_SETS } from './config.js';
import { normaliseRows, cleanSku } from './normalise.js';

export class ApiError extends Error {}

/** One GET; returns the response array or throws ApiError with the API's own message. */
async function getProducts(params, signal) {
  const qs = new URLSearchParams({ ...params, include: API_INCLUDE.join(',') });
  let res;
  try {
    res = await fetch(`${API_URL}?${qs}`, { signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(`Could not reach the server (${err.message}). Is "npm run dev" or "npm run preview" running?`);
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    // not JSON: reported below
  }
  if (!res.ok || !body || body.error) {
    const msg = body?.error?.map((e) => e.error).join('; ');
    const hint = res.status === 403 ? ' The token needs staff access for cost prices.' : '';
    throw new ApiError(`Product API error ${res.status}: ${msg || res.statusText || 'unexpected response'}.${hint}`);
  }
  if (!Array.isArray(body.response)) throw new ApiError('Product API returned no product list.');
  return body.response;
}

/** Every product of one brand. */
export function fetchBrandProducts(brand, { signal } = {}) {
  return getProducts({ brandName: brand }, signal);
}

/**
 * Products for the given SKUs, any brand, in batches.
 * SKUs containing "," or "%" are skipped: the API reads those as OR and wildcard.
 */
export async function fetchBySkus(skus, { signal, onProgress } = {}) {
  const usable = skus.filter((s) => !/[,%]/.test(s));
  const out = [];
  for (let i = 0; i < usable.length; i += SKU_LOOKUP_BATCH) {
    onProgress?.(i, usable.length);
    out.push(...(await getProducts({ sku: usable.slice(i, i + SKU_LOOKUP_BATCH).join(',') }, signal)));
  }
  return { products: out, skipped: skus.length - usable.length };
}

/** Product name as shown: name, then option values ("Red, 60m"). */
export function itemName(p) {
  const variant = p.variant ? String(p.variant).split(' || ').join(', ') : '';
  return variant ? `${p.productName} (${variant})` : p.productName ?? '';
}

/** Drop products that appear twice (same productId), e.g. from both requests. */
export function uniqueProducts(products) {
  const seen = new Set();
  return products.filter((p) => {
    const k = p.productId ?? `${p.sku}|${p.productName}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Price-list SKUs that are not among the products. */
export function unmatchedSkus(priceList, products) {
  const known = new Set(products.map((p) => cleanSku(p.sku)));
  return [...priceList.records.keys()].filter((s) => !known.has(s));
}

const statusOf = (p) => String(p.status ?? '').trim().toUpperCase() || '(blank)';

/** Number of products per Brightpearl status. */
export function countStatuses(products) {
  const counts = {};
  for (const p of products) counts[statusOf(p)] = (counts[statusOf(p)] ?? 0) + 1;
  return counts;
}

/**
 * Products -> { LD, L, A } normalised files (see normaliseRows), plus any
 * Brightpearl status not in STATUS_SETS.
 */
export function productsToSets(products) {
  const rows = { LD: [], L: [], A: [] };
  const unknown = new Set();
  products.forEach((p, i) => {
    const status = statusOf(p);
    let sets = STATUS_SETS[status];
    if (!sets) {
      unknown.add(status);
      sets = ['LD'];
    }
    const row = { ...p, itemName: itemName(p), __row: i + 1 };
    for (const s of sets) rows[s].push(row);
  });
  const files = {};
  for (const key of ['LD', 'L', 'A']) files[key] = normaliseRows({ rows: rows[key] }, COLUMN_MAP.api);
  return { ...files, unknownStatuses: [...unknown] };
}
