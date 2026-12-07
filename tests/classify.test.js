import { describe, it, expect } from 'vitest';
import { classify, setSummary, STATUS, isBundle } from '../src/classify.js';
import { makeFile, pl, bp } from './helpers.js';

const statusOf = (result, sku) => result.rows.find((r) => r.sku === sku)?.status;

// One file set that exercises every status.
function fullSet() {
  const P = makeFile('priceList', [
    pl('UPD', 11),
    pl('SAME', 10, { list: 20 }),
    pl('NEW', 5),
    pl('DISC', 7),
    pl('ARCH', 8),
    pl('CONF', 9),
  ]);
  const LD = makeFile('brightpearl', [
    bp('UPD', 10),
    bp('SAME', 10, { list: 20 }),
    bp('DISC', 7),
    bp('4240 X10', 30),
    bp('MISS', 4),
    bp('OLD', 3),
    bp('CONF', 9),
  ]);
  const L = makeFile('brightpearl', [
    bp('UPD', 10),
    bp('SAME', 10, { list: 20 }),
    bp('4240 X10', 30),
    bp('MISS', 4),
    bp('CONF', 9),
    bp('LONLY', 2),
  ]);
  const A = makeFile('brightpearl', [bp('ARCH', 8), bp('GONE', 1), bp('CONF', 9)]);
  return { P, LD, L, A };
}

describe('classify: every status', () => {
  const r = classify(fullSet());

  it.each([
    ['UPD', STATUS.UPDATED],
    ['SAME', STATUS.UNCHANGED],
    ['NEW', STATUS.NEW],
    ['DISC', STATUS.RELISTED_DISC],
    ['ARCH', STATUS.RELISTED_ARCH],
    ['4240 X10', STATUS.BUNDLE],
    ['MISS', STATUS.MISSING],
    ['CONF', STATUS.CONFLICT], // in A and LD
    ['LONLY', STATUS.CONFLICT], // in L but not LD
    ['OLD', STATUS.DISCONTINUED],
    ['GONE', STATUS.ARCHIVED],
  ])('%s is %s', (sku, status) => {
    expect(statusOf(r, sku)).toBe(status);
  });

  it('gives every SKU exactly one status', () => {
    const skus = r.rows.map((x) => x.sku);
    expect(new Set(skus).size).toBe(skus.length);
    expect(skus.length).toBe(11);
    expect(Object.values(r.counts).reduce((a, b) => a + b, 0)).toBe(11);
  });

  it('hides Discontinued and Archived SKUs not on the price list', () => {
    expect(r.rows.filter((x) => x.hidden).map((x) => x.sku).sort()).toEqual(['GONE', 'OLD']);
  });

  it('records which price fields changed', () => {
    const upd = r.rows.find((x) => x.sku === 'UPD');
    expect(upd.changedFields).toEqual(['gbpCost']);
    expect(upd.current.gbpCost).toBe(10);
    expect(upd.next.gbpCost).toBe(11);
    expect(upd.itemName).toBe('Item UPD');
  });
});

describe('classify: price comparison', () => {
  it('compares only fields mapped in both files', () => {
    const P = makeFile('priceList', [{ SKU: 'A', 'Price (GBPCOST)': 10 }]);
    const LD = makeFile('brightpearl', [bp('A', 10, { list: 99 })]);
    const r = classify({ P, LD });
    expect(statusOf(r, 'A')).toBe(STATUS.UNCHANGED);
    expect(r.rows[0].comparedFields).toEqual(['gbpCost']);
  });

  it('treats any differing mapped price as Updated', () => {
    const P = makeFile('priceList', [pl('A', 10, { retail: 25 })]);
    const LD = makeFile('brightpearl', [bp('A', 10, { retail: 24.99 })]);
    expect(statusOf(classify({ P, LD }), 'A')).toBe(STATUS.UPDATED);
  });

  it('a blank price-list price is not a change (it is a Missing price flag later)', () => {
    const P = makeFile('priceList', [pl('A', '--')]);
    const LD = makeFile('brightpearl', [bp('A', 10)]);
    expect(statusOf(classify({ P, LD }), 'A')).toBe(STATUS.UNCHANGED);
  });

  it('a new price where Brightpearl has none is a change', () => {
    const P = makeFile('priceList', [pl('A', 10)]);
    const LD = makeFile('brightpearl', [bp('A', null)]);
    expect(statusOf(classify({ P, LD }), 'A')).toBe(STATUS.UPDATED);
  });

  it('compares rounded values (12.345 equals 12.35)', () => {
    const P = makeFile('priceList', [pl('A', '12.345')]);
    const LD = makeFile('brightpearl', [bp('A', 12.35)]);
    expect(statusOf(classify({ P, LD }), 'A')).toBe(STATUS.UNCHANGED);
  });
});

describe('classify: missing slot 3', () => {
  const P = makeFile('priceList', [pl('A', 10), pl('B', 5)]);
  const LD = makeFile('brightpearl', [bp('A', 9), bp('B', 5), bp('C', 1), bp('C X2', 2)]);
  const r = classify({ P, LD });

  it('treats LD as Live/Discontinued and skips the split', () => {
    expect(r.split).toBe(false);
    expect(statusOf(r, 'A')).toBe(STATUS.UPDATED);
    expect(statusOf(r, 'B')).toBe(STATUS.UNCHANGED);
    expect(statusOf(r, 'C')).toBe(STATUS.MISSING);
    expect(statusOf(r, 'C X2')).toBe(STATUS.BUNDLE);
    expect(r.rows.every((x) => x.bpState === 'Live/Discontinued')).toBe(true);
    expect(r.counts[STATUS.RELISTED_DISC]).toBe(0);
  });

  it('works without slot 4 too', () => {
    expect(r.counts[STATUS.ARCHIVED]).toBe(0);
    expect(r.counts[STATUS.CONFLICT]).toBe(0);
  });
});

describe('isBundle', () => {
  it.each([
    ['4240 X10', true],
    ['BD620 X2', true],
    ['X10', false],
    ['4240X10', false],
    ['4240 X', false],
    ['4240 XL', false],
  ])('%s -> %s', (sku, expected) => expect(isBundle(sku)).toBe(expected));
});

describe('setSummary', () => {
  it('counts each set', () => {
    const { counts } = setSummary(fullSet());
    expect(counts).toEqual({ priceList: 6, archived: 3, live: 5, discontinued: 2 });
  });

  it('warns when L is not a subset of LD and when A overlaps LD', () => {
    const { warnings } = setSummary(fullSet());
    const texts = warnings.map((w) => w.text).join('\n');
    expect(texts).toMatch(/1 SKU\(s\) in the Live export are not in the default export/);
    expect(warnings.find((w) => /Live export/.test(w.text)).examples).toEqual(['LONLY']);
    expect(texts).toMatch(/1 SKU\(s\) appear in both the Archived and default exports/);
  });

  it('warns when Brand differs within an export', () => {
    const LD = makeFile('brightpearl', [bp('A', 1), bp('B', 1, { brand: 'Petzl' })]);
    const { warnings } = setSummary({ LD });
    expect(warnings.some((w) => /Brand varies within the Live \+ Discontinued export/.test(w.text))).toBe(true);
  });

  it('notes the skipped split when slot 3 is empty', () => {
    const LD = makeFile('brightpearl', [bp('A', 1)]);
    const { counts, warnings } = setSummary({ LD });
    expect(counts.liveOrDiscontinued).toBe(1);
    expect(warnings[0].level).toBe('info');
  });
});
