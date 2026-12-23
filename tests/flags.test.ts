import { describe, it, expect } from 'vitest';
import { classify } from '../src/lib/classify';
import { comparePrice, isDecimalSlip, flagRow, flagContext, highestSeverity, median, FLAG, DEFAULT_OPTIONS } from '../src/lib/flags';
import { buildRows, applyFlags, defaultOrder, summarise } from '../src/lib/viewmodel';
import { formatMoney } from '../src/lib/config';
import { makeFile, pl, bp, makeBp } from './helpers';
import type { Files, Flag, FlagOptions } from '../src/lib/types';

/** Classify a one-SKU (or more) set and return flags for `sku`. */
function flagsFor(files: Files, sku: string, opts: FlagOptions = DEFAULT_OPTIONS): Flag[] {
  const row = classify(files).rows.find((r) => r.sku === sku)!;
  return flagRow(row, flagContext(files), opts);
}
const names = (flags: Flag[]) => flags.map((f) => f.flag);
const sev = (flags: Flag[], flag: string) => flags.find((f) => f.flag === flag)?.severity;

// Price list vs Brightpearl, all four prices given as [gbp, land, list, retail].
type Four = Array<number | string | null>;
function pair(cur: Four, next: Four, extraP = {}, extraB = {}) {
  const [g, l, li, r] = cur, [g2, l2, li2, r2] = next;
  const P = makeFile('priceList', [pl('A', g2, { land: l2, list: li2, retail: r2, ...extraP })]);
  const LD = makeBp([bp('A', g, { land: l, list: li, retail: r, ...extraB })]);
  return { P, LD };
}
const same = [10, 11, 20, 24];

describe('comparePrice', () => {
  it('computes £ difference and Δ%', () => {
    expect(comparePrice(10, 11.2)).toEqual({ current: 10, next: 11.2, diff: 1.2, pct: expect.closeTo(12, 6) });
    expect(comparePrice(10, 9).pct).toBeCloseTo(-10);
  });
  it('Δ% is null when current is null or 0, or new is null', () => {
    expect(comparePrice(null, 5).pct).toBe(null);
    expect(comparePrice(0, 5).pct).toBe(null);
    expect(comparePrice(5, null).pct).toBe(null);
    expect(comparePrice(5, null).diff).toBe(null);
  });
});

describe('isDecimalSlip', () => {
  it.each([
    [10, 100, true],
    [10, 1, true],
    [10, 1000, true],
    [10, 0.1, true],
    [10, 101.9, true], // ratio 10.19, within 2% of 10
    [10, 103, false], // ratio 10.3
    [10, 12, false],
    [0, 5, false],
    [null, 5, false],
  ])('%s -> %s is %s', (c, n, expected) => expect(isDecimalSlip(c, n)).toBe(expected));
});

describe('flag rules', () => {
  it('no flags when nothing changed', () => {
    expect(flagsFor(pair(same, same), 'A')).toEqual([]);
  });

  it('Large change: |Δ%| ≥ red on any field is an Error', () => {
    const f = flagsFor(pair(same, [10, 11, 22, 24]), 'A'); // list +10%
    expect(sev(f, FLAG.LARGE)).toBe('error');
    expect(f.find((x) => x.flag === FLAG.LARGE)!.detail).toMatch(/List \+10\.0%/);
  });

  it('Notable change: amber ≤ |Δ%| < red is a Warn', () => {
    const f = flagsFor(pair(same, [10.5, 11, 20, 24]), 'A'); // +5%
    expect(sev(f, FLAG.NOTABLE)).toBe('warn');
    expect(names(f)).not.toContain(FLAG.LARGE);
  });

  it('below amber is not flagged as a change', () => {
    expect(flagsFor(pair(same, [10.4, 11, 20, 24]), 'A')).toEqual([]);
  });

  it('Price decrease at any size is a Warn', () => {
    const f = flagsFor(pair(same, [9.99, 11, 20, 24]), 'A');
    expect(names(f)).toEqual([FLAG.DECREASE]);
    expect(sev(f, FLAG.DECREASE)).toBe('warn');
  });

  it('Decimal slip is an Error (and also a Large change)', () => {
    const f = flagsFor(pair(same, [1, 11, 20, 24]), 'A');
    expect(sev(f, FLAG.DECIMAL)).toBe('error');
    expect(names(f)).toEqual(expect.arrayContaining([FLAG.LARGE, FLAG.DECREASE, FLAG.DECIMAL]));
  });

  it('Missing price: blank, zero or negative in the price list is an Error', () => {
    for (const bad of ['', '--', 0, -1]) {
      const f = flagsFor(pair(same, [bad, 11, 20, 24]), 'A');
      expect(sev(f, FLAG.MISSING_NEW)).toBe('error');
      expect(f.find((x) => x.flag === FLAG.MISSING_NEW)!.detail).toMatch(/GBP Cost (blank|£0\.00|−£1\.00)/);
    }
  });

  it('Missing price on a New SKU too', () => {
    const P = makeFile('priceList', [pl('N', null, { land: 1, list: 2, retail: 3 })]);
    const LD = makeBp([bp('X', 1)]);
    expect(names(flagsFor({ P, LD }, 'N'))).toEqual([FLAG.MISSING_NEW]);
  });

  it('current null or 0: no Δ%, Missing price on the Brightpearl side instead', () => {
    const f = flagsFor(pair([0, 11, 20, 24], [9.92, 11, 20, 24]), 'A');
    expect(names(f)).toEqual([FLAG.MISSING_CURRENT]);
    expect(sev(f, FLAG.MISSING_CURRENT)).toBe('error');
    const g = flagsFor(pair([null, 11, 20, 24], [9.92, 11, 20, 24]), 'A');
    expect(names(g)).toEqual([FLAG.MISSING_CURRENT]);
  });

  it('Duplicate SKU: Warn, Error when the duplicate rows’ prices differ', () => {
    const LD = makeBp([bp('A', 10), bp('B', 1)]);
    const same2 = { P: makeFile('priceList', [pl('A', 10), pl('A', 10)]), LD };
    expect(sev(flagsFor(same2, 'A'), FLAG.DUPLICATE)).toBe('warn');
    const differ = { P: makeFile('priceList', [pl('A', 10), pl('A', 12)]), LD };
    expect(sev(flagsFor(differ, 'A'), FLAG.DUPLICATE)).toBe('error');
    const inExport = { P: makeFile('priceList', [pl('B', 1)]), LD: makeBp([bp('B', 1), bp('B', 1)]) };
    expect(flagsFor(inExport, 'B').find((f) => f.flag === FLAG.DUPLICATE)!.detail).toMatch(/Brightpearl \(Live\/Discontinued\)/);
  });

  it('Brand mismatch: brand differs from the export’s majority is a Warn', () => {
    const P = makeFile('priceList', [pl('A', 1), pl('C', 1)]);
    const LD = makeBp([bp('A', 1), bp('B', 1), bp('C', 1, { brand: 'Petzl' })]);
    expect(sev(flagsFor({ P, LD }, 'C'), FLAG.BRAND)).toBe('warn');
    expect(names(flagsFor({ P, LD }, 'A'))).not.toContain(FLAG.BRAND);
  });

  it('Sells below cost: off by default, Error when on', () => {
    const files = pair([10, 11, 20, 24], [10, 11, 20, 10.5]); // retail 10.5 < landed 11 (also a large decrease)
    expect(names(flagsFor(files, 'A'))).not.toContain(FLAG.BELOW_COST);
    const on = flagsFor(files, 'A', { ...DEFAULT_OPTIONS, sellsBelowCost: true });
    expect(sev(on, FLAG.BELOW_COST)).toBe('error');
  });

  it('thresholds re-flag: a 7% rise is Notable at 5/10 and Large at 5/6', () => {
    const files = pair(same, [10.7, 11, 20, 24]);
    expect(names(flagsFor(files, 'A'))).toEqual([FLAG.NOTABLE]);
    expect(names(flagsFor(files, 'A', { ...DEFAULT_OPTIONS, red: 6 }))).toEqual([FLAG.LARGE]);
    expect(flagsFor(files, 'A', { ...DEFAULT_OPTIONS, amber: 8, red: 20 })).toEqual([]);
  });

  it('only compares fields mapped in both files', () => {
    const P = makeFile('priceList', [{ SKU: 'A', 'Price (GBPCOST)': 10 }]);
    const LD = makeBp([bp('A', 10, { list: 99 })]);
    expect(flagsFor({ P, LD }, 'A')).toEqual([]);
  });
});

describe('phase 2 acceptance: planted decimal slip and a 12% rise are red', () => {
  const P = makeFile('priceList', [pl('SLIP', 2.2, { land: 2.38, list: 44, retail: 52.8 }), pl('RISE', 58.24, { land: 56.16, list: 104, retail: 124.8 })]);
  const LD = makeBp([bp('SLIP', 22, { land: 23.76, list: 44, retail: 52.8 }), bp('RISE', 52, { land: 56.16, list: 104, retail: 124.8 })]);
  const files = { P, LD };
  const rows = applyFlags(buildRows(classify(files)), files);
  const row = (s: string) => rows.find((r) => r.sku === s)!;

  it('decimal slip row is red (Error)', () => {
    expect(row('SLIP').severity).toBe('error');
    expect(row('SLIP').flagNames).toContain(FLAG.DECIMAL);
  });
  it('12% rise row is red (Error, Large change)', () => {
    expect(row('RISE').gbpCost_pct).toBeCloseTo(12);
    expect(row('RISE').severity).toBe('error');
    expect(row('RISE').flagNames).toEqual([FLAG.LARGE]);
  });
});

describe('view model', () => {
  const o = { land: 11, list: 20, retail: 24 };
  const P = makeFile('priceList', [pl('A', 11, o), pl('B', 8, o), pl('C', 10, o), pl('N', 5, o)]);
  const LD = makeBp([bp('A', 10, o), bp('B', 10, o), bp('C', 10, o), bp('Z', 0, o)]);
  const files = { P, LD };
  const rows = applyFlags(buildRows(classify(files)), files);

  it('flattens prices with £ and % change', () => {
    const a = rows.find((r) => r.sku === 'A')!;
    expect(a).toMatchObject({ gbpCost_cur: 10, gbpCost_new: 11, gbpCost_diff: 1 });
    expect(a.gbpCost_pct).toBeCloseTo(10);
    expect(rows.find((r) => r.sku === 'N')!.gbpCost_pct).toBe(null); // New: nothing to compare
  });

  it('orders by largest absolute GBP cost change, no-change-data last', () => {
    expect(defaultOrder(rows).map((r) => r.sku)).toEqual(['B', 'A', 'C', 'N', 'Z']);
  });

  it('summarises errors, warnings and the median GBP Δ%', () => {
    const s = summarise(rows);
    expect(s.errors).toBe(2); // A +10% large; B −20% large
    expect(s.warns).toBe(0);
    expect(s.medianGbpPct).toBeCloseTo(0); // −20, 0, +10
  });
});

describe('helpers', () => {
  it('highestSeverity', () => {
    expect(highestSeverity([])).toBe(null);
    expect(highestSeverity([{ flag: 'x', detail: '', severity: 'warn' }, { flag: 'y', detail: '', severity: 'error' }])).toBe('error');
  });
  it('median', () => {
    expect(median([3, null, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([null])).toBe(null);
  });
});

describe('EUR cost', () => {
  it('is compared like the other prices when the price list has it, and shown in euros', () => {
    const P = makeFile('priceList', [pl('A', null, { eur: 12 }), pl('B', null, { eur: 50 })]);
    const LD = makeBp([bp('A', 9, { eur: 10 }), bp('B', 40, { eur: 50, id: 2 })]);
    const files = { P, LD, L: LD, A: makeBp([]) };
    const rows = defaultOrder(applyFlags(buildRows(classify(files)), files));
    const a = rows.find((r) => r.sku === 'A')!;
    expect(a.changedFields).toContain('eurCost');
    expect(a.eurCost_pct).toBeCloseTo(20);
    expect(rows[0]!.sku).toBe('A'); // ordered by EUR change when there is no GBP cost
    expect(summarise(rows).medianGbpPct).toBeCloseTo(10);
    expect(a.flags.find((f) => f.flag === 'Large change')!.detail).toMatch(/EUR Cost \+20\.0%/);
  });

  const flagsOf = (next: { gbp: number | null; eur: number | null }, cur: { gbp: number | null; eur: number | null }) => {
    const LD = makeBp([bp('A', cur.gbp, { eur: cur.eur, land: 5, list: 9, retail: 9 })]);
    const files = { P: makeFile('priceList', [pl('A', next.gbp, { eur: next.eur, land: 5, list: 9, retail: 9 })]), LD, L: LD, A: makeBp([]) };
    return applyFlags(buildRows(classify(files)), files)[0]!.flags;
  };

  it('does not flag one missing cost in the price list, but does flag both', () => {
    const cur = { gbp: 10, eur: 12 };
    expect(flagsOf({ gbp: 10, eur: null }, cur)).toEqual([]);
    expect(flagsOf({ gbp: 0, eur: 12 }, cur)).toEqual([]);
    const both = flagsOf({ gbp: null, eur: 0 }, cur).find((f) => f.flag === FLAG.MISSING_NEW)!;
    expect(both.detail).toBe('GBP Cost blank; EUR Cost €0.00');
    expect(flagsOf({ gbp: 10, eur: -1 }, cur).map((f) => f.flag)).toContain(FLAG.MISSING_NEW); // negative is wrong, not missing
  });

  it('flags a cost Brightpearl lacks only when no cost could be compared', () => {
    const next = { gbp: 10, eur: 12 };
    expect(flagsOf(next, { gbp: 10, eur: null })).toEqual([]);
    expect(flagsOf(next, { gbp: null, eur: 12 })).toEqual([]);
    expect(flagsOf(next, { gbp: null, eur: null }).map((f) => f.flag)).toEqual([FLAG.MISSING_CURRENT]);
    expect(flagsOf({ gbp: null, eur: 12 }, { gbp: 10, eur: null }).map((f) => f.flag)).toEqual([FLAG.MISSING_CURRENT]);
  });

  it('formats amounts with their currency', () => {
    expect(formatMoney('gbpCost', 12.5)).toBe('£12.50');
    expect(formatMoney('eurCost', 3)).toBe('€3.00');
    expect(formatMoney('eurCost', -0.8, true)).toBe('−€0.80');
    expect(formatMoney('retailPrice', 1.2, true)).toBe('+£1.20');
    expect(formatMoney('listPrice', 0, true)).toBe('£0.00');
  });
});
