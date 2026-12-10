import { describe, it, expect, vi, afterEach } from 'vitest';
import { productsToSets, itemName, uniqueProducts, unmatchedSkus, countStatuses, fetchBrandProducts, fetchBrandsProducts, fetchProductsBy, fetchSupplierNames, fetchBySkus, ApiError } from '../src/lib/api';
import { suggestBrand, brandLabel } from '../src/components/BrandPicker';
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
    const files = { P, ...productsToSets([bp('A', 10, { brand: 'Beal' }), bp('B', 10, { brand: 'Petzl', id: 2 })]), brands: ['beal'] };
    const rows = applyFlags(buildRows(classify(files)), files);
    expect(rows.find((r) => r.sku === 'A')!.flagNames).not.toContain('Brand mismatch');
    expect(rows.find((r) => r.sku === 'B')!.flagNames).toContain('Brand mismatch');
  });

  it('accepts any of several chosen brands', () => {
    const P = makeFile('priceList', [pl('A', 10), pl('B', 10), pl('C', 10)]);
    const sets = productsToSets([bp('A', 10, { brand: 'Beal' }), bp('B', 10, { brand: 'Petzl', id: 2 }), bp('C', 10, { brand: 'DMM', id: 3 })]);
    const files = { P, ...sets, brands: ['Beal', 'Petzl'] };
    const rows = applyFlags(buildRows(classify(files)), files);
    expect(rows.filter((r) => r.flagNames.includes('Brand mismatch')).map((r) => r.sku)).toEqual(['C']);
    expect(rows.find((r) => r.sku === 'C')!.flags.find((f) => f.flag === 'Brand mismatch')!.detail).toMatch(/one of Beal, Petzl/);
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

  it('labels the brand dropdown by what is ticked', () => {
    expect(brandLabel([])).toBe('Choose brands…');
    expect(brandLabel(['Beal', 'Petzl'])).toBe('Beal, Petzl');
    expect(brandLabel(['Beal', 'Petzl', 'DMM'])).toBe('3 brands');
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

  it('fetches several brands, one request each, and counts per brand', async () => {
    const f = vi.fn(async (url: string) => {
      const brand = new URL(url, 'http://x/').searchParams.get('brandName');
      const response = brand === 'Beal' ? [bp('A', 1, { brand: 'Beal' }), bp('B', 1, { brand: 'Beal', id: 2 })] : brand === 'Petzl' ? [bp('C', 1, { brand: 'Petzl', id: 3 })] : [];
      return new Response(JSON.stringify({ response }), { status: 200 });
    });
    vi.stubGlobal('fetch', f);
    const progress: number[] = [];
    const { products, perBrand } = await fetchBrandsProducts(['Beal', 'Petzl', 'DMM'], { onProgress: (d) => progress.push(d) });
    expect(f).toHaveBeenCalledTimes(3);
    expect(products.map((p) => p.sku)).toEqual(['A', 'B', 'C']);
    expect(perBrand).toEqual({ Beal: 2, Petzl: 1, DMM: 0 });
    expect(progress).toEqual([1, 2, 3]);
  });

  it('fetches by supplier with the primarySupplierName filter', async () => {
    const f = reply(200, { response: [bp('A', 1)] });
    vi.stubGlobal('fetch', f);
    const { counts } = await fetchProductsBy('primarySupplierName', ['Beal UK']);
    expect(new URL(f.mock.calls[0]![0], 'http://x/').searchParams.get('primarySupplierName')).toBe('Beal UK');
    expect(counts).toEqual({ 'Beal UK': 1 });
  });

  it('lists supplier names once each, sorted, asking only for that column', async () => {
    const f = reply(200, { response: [{ primarySupplierName: 'Petzl' }, { primarySupplierName: 'beal uk' }, { primarySupplierName: 'Petzl' }, { primarySupplierName: null }, { primarySupplierName: ' ' }] });
    vi.stubGlobal('fetch', f);
    expect(await fetchSupplierNames()).toEqual(['beal uk', 'Petzl']);
    const url = new URL(f.mock.calls[0]![0], 'http://x/');
    expect(url.searchParams.get('include')).toBe('primarySupplierName');
    expect(url.searchParams.get('status')).toBe('LIVE,DISCONTINUED');
  });
});
