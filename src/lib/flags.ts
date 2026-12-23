// Price comparison and flag rules. Pure functions: no DOM.

import { COST_FIELDS, PRICE_FIELDS, FIELD_LABELS, THRESHOLDS, formatMoney } from './config';
import { round2 } from './normalise';
import type { BpSetKey, ClassifiedRow, Files, Flag, FlagOptions, PriceField, SetKey, Severity } from './types';

export const SEVERITY = { ERROR: 'error', WARN: 'warn' } as const satisfies Record<string, Severity>;
const RANK: Record<Severity, number> = { error: 2, warn: 1 };

export const FLAG = {
  LARGE: 'Large change',
  NOTABLE: 'Notable change',
  DECREASE: 'Price decrease',
  DECIMAL: 'Decimal slip',
  MISSING_NEW: 'No new price',
  MISSING_CURRENT: 'No current price',
  DUPLICATE: 'Duplicate SKU',
  BRAND: 'Brand mismatch',
  BELOW_COST: 'Sells below cost',
} as const;
export type FlagName = (typeof FLAG)[keyof typeof FLAG];
export const FLAG_ORDER: FlagName[] = Object.values(FLAG);

export interface FlagContext {
  priceListFields: PriceField[];
  /** The brands each Brightpearl set should be; empty when unknown. */
  expectedBrands: Record<BpSetKey, string[]>;
}

export const DEFAULT_OPTIONS: FlagOptions = { amber: THRESHOLDS.amber, red: THRESHOLDS.red, sellsBelowCost: false };

const DECIMAL_TARGETS = [10, 0.1, 100, 0.01];
const DECIMAL_TOLERANCE = 0.02;

/**
 * Current vs new for one price field. pct is a percentage (12.5 = +12.5%),
 * null when current is null or 0 or new is null.
 */
export function comparePrice(current: number | null, next: number | null) {
  const diff = current != null && next != null ? round2(next - current) : null;
  const pct = current != null && current !== 0 && next != null ? ((next - current) / current) * 100 : null;
  return { current, next, diff, pct };
}

/** Ratio new ÷ current within 2% of 10, 0.1, 100 or 0.01. */
export function isDecimalSlip(current: number | null, next: number | null): boolean {
  if (!current || !next || current <= 0 || next <= 0) return false;
  const ratio = next / current;
  return DECIMAL_TARGETS.some((t) => Math.abs(ratio / t - 1) <= DECIMAL_TOLERANCE);
}

const label = (f: PriceField) => FIELD_LABELS[f];
const isCost = (f: PriceField) => COST_FIELDS.includes(f);
const list = (fields: PriceField[]) => fields.map(label).join(', ');
const pctText = (p: number) => `${p > 0 ? '+' : ''}${p.toFixed(1)}%`;

/** Flags for one classified row. Thresholds in opts are percentages. */
export function flagRow(row: ClassifiedRow, ctx: FlagContext, opts: FlagOptions = DEFAULT_OPTIONS): Flag[] {
  const out: Flag[] = [];
  const add = (flag: FlagName, severity: Severity, detail: string) => out.push({ flag, severity, detail });
  const matched = row.inP && row.bpSet != null;

  if (matched) {
    const large: string[] = [], notable: string[] = [], down: string[] = [], slip: string[] = [];
    let noCurrent: PriceField[] = [];
    let costCompared = false;
    for (const f of row.comparedFields) {
      const { current, next, pct } = comparePrice(row.current[f], row.next[f]);
      if (next == null) continue; // reported as Missing price (price list)
      if (current == null || current === 0) {
        noCurrent.push(f);
        continue;
      }
      if (isCost(f)) costCompared = true;
      const a = Math.abs(pct!);
      const text = `${label(f)} ${pctText(pct!)}`;
      if (a >= opts.red) large.push(text);
      else if (a >= opts.amber) notable.push(text);
      if (pct! < 0) down.push(text);
      if (isDecimalSlip(current, next)) slip.push(`${label(f)} ${formatMoney(f, current)} → ${formatMoney(f, next)}`);
    }
    if (large.length) add(FLAG.LARGE, SEVERITY.ERROR, large.join('; '));
    if (notable.length) add(FLAG.NOTABLE, SEVERITY.WARN, notable.join('; '));
    if (down.length) add(FLAG.DECREASE, SEVERITY.WARN, down.join('; '));
    if (slip.length) add(FLAG.DECIMAL, SEVERITY.ERROR, slip.join('; '));
    // One cost is enough: a cost Brightpearl lacks only matters if no other cost was compared.
    if (costCompared) noCurrent = noCurrent.filter((f) => !isCost(f));
    if (noCurrent.length) add(FLAG.MISSING_CURRENT, SEVERITY.ERROR, `${list(noCurrent)} blank or 0 in Brightpearl`);
  }

  if (row.inP) {
    // One cost is enough: a blank or 0 GBP or EUR cost is fine when the other has a price.
    const hasCost = COST_FIELDS.some((f) => (row.next[f] ?? 0) > 0);
    const bad = ctx.priceListFields.filter((f) => {
      const v = row.next[f];
      return v == null || v === 0 ? !(isCost(f) && hasCost) : v < 0;
    });
    if (bad.length) {
      add(
        FLAG.MISSING_NEW,
        SEVERITY.ERROR,
        bad.map((f) => `${label(f)} ${row.next[f] == null ? 'blank' : formatMoney(f, row.next[f]!)}`).join('; '),
      );
    }
  }

  const dups = (Object.entries(row.duplicates) as Array<[SetKey, ClassifiedRow['duplicates'][SetKey]]>).filter(([, d]) => d);
  if (dups.length) {
    const differ = dups.some(([, d]) => d!.pricesDiffer);
    add(
      FLAG.DUPLICATE,
      differ ? SEVERITY.ERROR : SEVERITY.WARN,
      dups.map(([set, d]) => `${d!.count}× in ${SET_NAMES[set]}${d!.pricesDiffer ? ' with differing prices' : ''}`).join('; '),
    );
  }

  const expected = row.bpSet ? ctx.expectedBrands[row.bpSet] : [];
  if (expected.length && row.brand && !expected.some((b) => b.toLowerCase() === row.brand!.toLowerCase())) {
    const want = expected.length === 1 ? `"${expected[0]}"` : `one of ${expected.join(', ')}`;
    add(FLAG.BRAND, SEVERITY.WARN, `Brand in Brightpearl is "${row.brand}", not ${want}`);
  }

  if (opts.sellsBelowCost && row.inP) {
    const { retailPrice: retail, landedCost: landed } = row.next;
    if (retail != null && landed != null && retail < landed) {
      add(FLAG.BELOW_COST, SEVERITY.ERROR, `Retail ${formatMoney('retailPrice', retail)} < landed ${formatMoney('landedCost', landed)}`);
    }
  }
  return out;
}

const SET_NAMES: Record<SetKey, string> = { P: 'price list', LD: 'Brightpearl (Live/Discontinued)', L: 'Brightpearl (Live)', A: 'Brightpearl (Archived)' };

/** Highest severity of a row's flags: 'error', 'warn' or null. */
export function highestSeverity(flags: Flag[]): Severity | null {
  let best: Severity | null = null;
  for (const f of flags) if (!best || RANK[f.severity] > RANK[best]) best = f.severity;
  return best;
}

/**
 * Context shared by every row: which price-list fields exist, and the brands each
 * Brightpearl set should be (the brands chosen for the run, else the set's most common brand).
 */
export function flagContext(files: Files): FlagContext {
  const expectedBrands = {} as FlagContext['expectedBrands'];
  for (const key of ['LD', 'L', 'A'] as const) {
    const majority = files[key]?.brands?.[0]?.brand;
    expectedBrands[key] = files.brands?.length ? [...files.brands] : majority ? [majority] : [];
  }
  return { priceListFields: files.P ? files.P.mappedPriceFields : [], expectedBrands };
}

/** Median of the non-null values, or null. */
export function median(values: Array<number | null | undefined>): number | null {
  const v = values.filter((x): x is number => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

export { PRICE_FIELDS };
