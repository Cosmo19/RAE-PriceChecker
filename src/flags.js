// Price comparison and flag rules. Pure functions: no DOM.

import { PRICE_FIELDS, FIELD_LABELS, THRESHOLDS } from './config.js';
import { round2 } from './normalise.js';

export const SEVERITY = { ERROR: 'error', WARN: 'warn' };
const RANK = { error: 2, warn: 1 };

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
};
export const FLAG_ORDER = Object.values(FLAG);

export const DEFAULT_OPTIONS = { amber: THRESHOLDS.amber, red: THRESHOLDS.red, sellsBelowCost: false };

const DECIMAL_TARGETS = [10, 0.1, 100, 0.01];
const DECIMAL_TOLERANCE = 0.02;

/**
 * Current vs new for one price field. pct is a percentage (12.5 = +12.5%),
 * null when current is null or 0 or new is null.
 */
export function comparePrice(current, next) {
  const diff = current != null && next != null ? round2(next - current) : null;
  const pct = current != null && current !== 0 && next != null ? ((next - current) / current) * 100 : null;
  return { current, next, diff, pct };
}

/** Ratio new ÷ current within 2% of 10, 0.1, 100 or 0.01. */
export function isDecimalSlip(current, next) {
  if (!current || !next || current <= 0 || next <= 0) return false;
  const ratio = next / current;
  return DECIMAL_TARGETS.some((t) => Math.abs(ratio / t - 1) <= DECIMAL_TOLERANCE);
}

const label = (f) => FIELD_LABELS[f];
const list = (fields) => fields.map(label).join(', ');
const pctText = (p) => `${p > 0 ? '+' : ''}${p.toFixed(1)}%`;

/**
 * Flags for one classified row (classify.js output).
 * @param row classified row
 * @param ctx {{ priceListFields: string[], majorityBrand: Object<string,string|null> }}
 * @param opts {{ amber: number, red: number, sellsBelowCost: boolean }} percentages
 * @returns {Array<{flag: string, severity: string, detail: string}>}
 */
export function flagRow(row, ctx, opts = DEFAULT_OPTIONS) {
  const out = [];
  const add = (flag, severity, detail) => out.push({ flag, severity, detail });
  const matched = row.inP && row.bpSet != null;

  if (matched) {
    const large = [], notable = [], down = [], slip = [], noCurrent = [];
    for (const f of row.comparedFields) {
      const { current, next, pct } = comparePrice(row.current[f], row.next[f]);
      if (next == null) continue; // reported as Missing price (price list)
      if (current == null || current === 0) {
        noCurrent.push(f);
        continue;
      }
      const a = Math.abs(pct);
      const text = `${label(f)} ${pctText(pct)}`;
      if (a >= opts.red) large.push(text);
      else if (a >= opts.amber) notable.push(text);
      if (pct < 0) down.push(text);
      if (isDecimalSlip(current, next)) slip.push(`${label(f)} ${current.toFixed(2)} → ${next.toFixed(2)}`);
    }
    if (large.length) add(FLAG.LARGE, SEVERITY.ERROR, large.join('; '));
    if (notable.length) add(FLAG.NOTABLE, SEVERITY.WARN, notable.join('; '));
    if (down.length) add(FLAG.DECREASE, SEVERITY.WARN, down.join('; '));
    if (slip.length) add(FLAG.DECIMAL, SEVERITY.ERROR, slip.join('; '));
    if (noCurrent.length) add(FLAG.MISSING_CURRENT, SEVERITY.ERROR, `${list(noCurrent)} blank or 0 in Brightpearl`);
  }

  if (row.inP) {
    const bad = ctx.priceListFields.filter((f) => row.next[f] == null || row.next[f] <= 0);
    if (bad.length) {
      add(
        FLAG.MISSING_NEW,
        SEVERITY.ERROR,
        bad.map((f) => `${label(f)} ${row.next[f] == null ? 'blank' : row.next[f].toFixed(2)}`).join('; '),
      );
    }
  }

  const dups = Object.entries(row.duplicates).filter(([, d]) => d);
  if (dups.length) {
    const differ = dups.some(([, d]) => d.pricesDiffer);
    add(
      FLAG.DUPLICATE,
      differ ? SEVERITY.ERROR : SEVERITY.WARN,
      dups.map(([set, d]) => `${d.count}× in ${SET_NAMES[set]}${d.pricesDiffer ? ' with differing prices' : ''}`).join('; '),
    );
  }

  const majority = row.bpSet ? ctx.majorityBrand[row.bpSet] : null;
  if (majority && row.brand && row.brand.toLowerCase() !== majority.toLowerCase()) {
    add(FLAG.BRAND, SEVERITY.WARN, `Brand in Brightpearl is "${row.brand}", not "${majority}"`);
  }

  if (opts.sellsBelowCost && row.inP) {
    const { retailPrice: retail, landedCost: landed } = row.next;
    if (retail != null && landed != null && retail < landed) {
      add(FLAG.BELOW_COST, SEVERITY.ERROR, `Retail ${retail.toFixed(2)} < landed ${landed.toFixed(2)}`);
    }
  }
  return out;
}

const SET_NAMES = { P: 'price list', LD: 'Brightpearl (Live/Discontinued)', L: 'Brightpearl (Live)', A: 'Brightpearl (Archived)' };

/** Highest severity of a row's flags: 'error', 'warn' or null. */
export function highestSeverity(flags) {
  let best = null;
  for (const f of flags) if (!best || RANK[f.severity] > RANK[best]) best = f.severity;
  return best;
}

/**
 * Context shared by every row: which price-list fields exist, and the brand each
 * Brightpearl set should be (the brand chosen for the run, else the set's most common brand).
 */
export function flagContext(files) {
  const majorityBrand = {};
  for (const key of ['LD', 'L', 'A']) majorityBrand[key] = files.brand ?? files[key]?.brands?.[0]?.brand ?? null;
  return { priceListFields: files.P ? files.P.mappedPriceFields : [], majorityBrand };
}

/** Median of the non-null values, or null. */
export function median(values) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

export { PRICE_FIELDS };
