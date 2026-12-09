import { describe, it, expect, vi, afterEach } from 'vitest';
import { productsToSets, itemName, uniqueProducts, unmatchedSkus, countStatuses, fetchBrandProducts, fetchBySkus, ApiError } from '../src/lib/api';
import { suggestBrand } from '../src/components/BrandPicker';
import { classify, STATUS } from '../src/lib/classify';
import { applyFlags, buildRows } from '../src/lib/viewmodel';
import { makeFile, pl, bp } from './helpers';

describe('productsToSets', () => {
  const products = [
    bp('LIVE1', 10),
    bp('DISC1', 10, { status: 'DISCONTINUED', id: 2 }),
    bp('ARCH1', 10, { status: 'ARCHIVED', id: 3 }),
    bp('ODD1', 10, { status: 'Draft', id: 4 }),
  ];

  it('puts Live in LD and L, Discontinued in LD, Archived in A', () => {
    const s = productsToSets(products);
    expect([...s.L.records.keys()]).toEqual(['LIVE1']);
    expect([...s.LD.records.keys()].sort()).toEqual(['DISC1', 'LIVE1', 'ODD1']);
    expect([...s.A.records.keys()]).toEqual(['ARCH1']);
  });

  it('reports unknown statuses and treats them as Discontinued', () => {
    expect(productsToSets(products).unknownStatuses).toEqual(['DRAFT']);
  });

  it('reads API prices given as strings, to 2 dp', () => {
    const s = productsToSets([{ ...bp('A', null), costPrice: '73.8500000000', listPrice: '110.6400000000' }]);
    expect(s.LD.records.get('A')!.fields).toMatchObject({ gbpCost: 73.85, listPrice: 110.64, landedCost: null });
  });

  it('counts statuses', () => {
    expect(countStatuses(products)).toEqual({ LIVE: 1, DISCONTINUED: 1, ARCHIVED: 1, DRAFT: 1 });
  });

  it('gives the statuses classify expects', () => {
    const P = makeFile('priceList', [pl('LIVE1', 11), pl('DISC1', 10), pl('ARCH1', 10), pl('NEW1', 5)]);
    const { rows } = classify({ P, ...productsToSets(products) });
    const by = Object.fromEntries(rows.map((r) => [r.sku, r.status]));
    expect(by).toMatchObject({ LIVE1: STATUS.UPDATED, DISC1: STATUS.RELISTED_DISC, ARCH1: STATUS.RELISTED_ARCH, NEW1: STATUS.NEW, ODD1: STATUS.DISCONTINUED });
  });

  it('flags a SKU found under another brand than the one chosen', () => {
    const P = makeFile('priceList', [pl('A', 10), pl('B', 10)]);
    const files = { P, ...productsToSets([bp('A', 10, { brand: 'Beal' }), bp('B', 10, { brand: 'Petzl', id: 2 })]), brand: 'beal' };
    const rows = applyFlags(buildRows(classify(files)), files);
    expect(rows.find((r) => r.sku === 'A')!.flagNames).not.toContain('Brand mismatch');
    expect(rows.find((r) => r.sku === 'B')!.flagNames).toContain('Brand mismatch');
  });
});

describe('product helpers', () => {
  it('builds the product name from name and option values', () => {
    expect(itemName({ productName: 'DMM Superfly', variant: 'Adze' })).toBe('DMM Superfly (Adze)');
    expect(itemName({ productName: 'Rope', variant: 'Red || 60m' })).toBe('Rope (Red, 60m)');
    expect(itemName({ productName: 'Chalk', variant: null })).toBe('Chalk');
  });

  it('drops repeated products by productId', () => {
    expect(uniqueProducts([bp('A', 1, { id: 1 }), bp('A', 1, { id: 1 }), bp('B', 1, { id: 2 })])).toHaveLength(2);
  });

  it('lists price-list SKUs with no product, matching after cleaning', () => {
    const P = makeFile('priceList', [pl('abc 1', 1), pl('XYZ', 1)]);
    expect(unmatchedSkus(P, [{ sku: ' ABC  1' }])).toEqual(['XYZ']);
  });

  it('suggests a brand from the filename, longest match first', () => {
    const brands = ['Black', 'Black Diamond', 'Beal', 'DMM'];
    expect(suggestBrand('Beal_-_New_Price_List.xls', brands)).toBe('Beal');
    expect(suggestBrand('black-diamond 2027.xlsx', brands)).toBe('Black Diamond');
    expect(suggestBrand('prices.xls', brands)).toBe(null);
  });
});

describe('fetching', () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (status: number, body: unknown) =>
    vi.fn(async (_url: string) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  it('asks for the brand and the fields it needs', async () => {
    const f = reply(200, { response: [bp('A', 1)] });
    vi.stubGlobal('fetch', f);
    expect(await fetchBrandProducts('8b+')).toHaveLength(1);
    const url = new URL(f.mock.calls[0]![0], 'http://x/');
    expect(url.pathname).toBe('/api/product');
    expect(url.searchParams.get('brandName')).toBe('8b+');
    expect(url.searchParams.get('include')!.split(',')).toEqual(expect.arrayContaining(['sku', 'costPrice', 'landedCostPrice', 'listPrice', 'retailPrice', 'status']));
  });

  it("raises the API's own error message", async () => {
    vi.stubGlobal('fetch', reply(403, { error: [{ errorCode: 'R0003', error: 'Include column costPrice requires staff' }] }));
    await expect(fetchBrandProducts('Beal')).rejects.toThrow(ApiError);
    await expect(fetchBrandProducts('Beal')).rejects.toThrow(/403: Include column costPrice requires staff/);
  });

  it('looks SKUs up in batches and skips ones the API would misread', async () => {
    const f = reply(200, { response: [] });
    vi.stubGlobal('fetch', f);
    const skus = Array.from({ length: 150 }, (_, i) => `S${i}`);
    const { skipped } = await fetchBySkus([...skus, 'A,B', '50%']);
    expect(skipped).toBe(2);
    expect(f).toHaveBeenCalledTimes(2);
    expect(new URL(f.mock.calls[1]![0], 'http://x/').searchParams.get('sku')!.split(',')).toHaveLength(50);
  });
});
