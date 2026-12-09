// Set logic and statuses. Pure functions: no DOM, no SheetJS.
//
// Sets: P = price list, LD = Live + Discontinued export, L = Live-only export,
// A = Archived export. Live = LD ∩ L, Discontinued = LD − L. Without L the
// split is skipped and every LD row counts as "Live/Discontinued".

import { BUNDLE_PATTERN, PRICE_FIELDS } from './config';
import type { ClassifiedRow, ClassifyResult, Files, NormalisedFile, PriceField, Prices, SkuRecord, BpSetKey } from './types';

export const STATUS = {
  UPDATED: 'Updated',
  UNCHANGED: 'Unchanged',
  NEW: 'New',
  RELISTED_DISC: 'Re-listed (Discontinued)',
  RELISTED_ARCH: 'Re-listed (Archived)',
  BUNDLE: 'Bundle – not on price list',
  MISSING: 'Missing from price list',
  CONFLICT: 'Conflict',
  DISCONTINUED: 'Discontinued – not on price list',
  ARCHIVED: 'Archived – not on price list',
} as const;

export type Status = (typeof STATUS)[keyof typeof STATUS];

/** Display order of statuses. */
export const STATUS_ORDER: Status[] = [
  STATUS.UPDATED,
  STATUS.NEW,
  STATUS.RELISTED_DISC,
  STATUS.RELISTED_ARCH,
  STATUS.MISSING,
  STATUS.BUNDLE,
  STATUS.CONFLICT,
  STATUS.UNCHANGED,
  STATUS.DISCONTINUED,
  STATUS.ARCHIVED,
];

/** Expected, so hidden unless the user asks for them. */
export const HIDDEN_BY_DEFAULT: ReadonlySet<string> = new Set<string>([STATUS.DISCONTINUED, STATUS.ARCHIVED]);

export const isBundle = (sku: string): boolean => BUNDLE_PATTERN.test(sku);

const keys = (file: NormalisedFile | null | undefined): Map<string, SkuRecord> => (file ? file.records : new Map());

export interface SetWarning {
  level: 'info' | 'warn';
  text: string;
  examples?: string[];
}

export interface SetCounts {
  priceList: number | null;
  archived: number | null;
  live?: number;
  discontinued?: number;
  liveOrDiscontinued?: number;
}

/** Per-set counts and cross-set warnings. */
export function setSummary({ P, LD, L, A }: Files): { counts: SetCounts; warnings: SetWarning[]; split: boolean } {
  const p = keys(P), ld = keys(LD), l = keys(L), a = keys(A);
  const split = Boolean(L);
  const counts: SetCounts = { priceList: P ? p.size : null, archived: A ? a.size : null };
  if (LD) {
    if (split) {
      let live = 0;
      for (const sku of ld.keys()) if (l.has(sku)) live++;
      counts.live = live;
      counts.discontinued = ld.size - live;
    } else {
      counts.liveOrDiscontinued = ld.size;
    }
  }

  const warnings: SetWarning[] = [];
  if (LD && !split) {
    warnings.push({
      level: 'info',
      text: 'No Live-only export (slot 3): Live and Discontinued cannot be told apart, so every SKU in the default export is treated as Live/Discontinued.',
    });
  }
  if (LD && L) {
    const notInLD = [...l.keys()].filter((s) => !ld.has(s));
    if (notInLD.length) {
      warnings.push({
        level: 'warn',
        text: `${notInLD.length} SKU(s) in the Live export are not in the default export, so Live is not a subset of Live + Discontinued. They will show as Conflict.`,
        examples: notInLD.slice(0, 5),
      });
    }
  }
  if (LD && A) {
    const both = [...a.keys()].filter((s) => ld.has(s));
    if (both.length) {
      warnings.push({
        level: 'warn',
        text: `${both.length} SKU(s) appear in both the Archived and default exports. They will show as Conflict.`,
        examples: both.slice(0, 5),
      });
    }
  }
  for (const [label, file] of [['Live + Discontinued', LD], ['Live', L], ['Archived', A]] as const) {
    if (file?.brands && file.brands.length > 1) {
      warnings.push({
        level: 'warn',
        text: `Brand varies within the ${label} export: ${file.brands.map((b) => `${b.brand} (${b.count})`).join(', ')}.`,
      });
    }
  }
  return { counts, warnings, split };
}

/**
 * Which price fields to compare: those mapped in the price list and in the
 * Brightpearl file the current prices come from.
 */
function comparableFields(P: NormalisedFile | null | undefined, bpFile: NormalisedFile | null | undefined): PriceField[] {
  if (!P || !bpFile) return [];
  return PRICE_FIELDS.filter((f) => P.mappedPriceFields.includes(f) && bpFile.mappedPriceFields.includes(f));
}

/**
 * A price "differs" when the price list has a value that is not equal to the
 * current one. A blank price-list value is not a change here: it is reported
 * as a Missing price flag (phase 2).
 */
export function changedFields(newRec: SkuRecord, curRec: SkuRecord, fields: PriceField[]): PriceField[] {
  return fields.filter((f) => {
    const n = newRec.fields[f];
    return n != null && n !== curRec.fields[f];
  });
}

interface Membership {
  inP: boolean;
  inLD: boolean;
  inL: boolean;
  inA: boolean;
  live: boolean;
  sku: string;
  split: boolean;
}

function statusFor({ inP, inLD, inL, inA, live, sku, split }: Membership): Status | null {
  if ((inA && inLD) || (split && inL && !inLD)) return STATUS.CONFLICT;
  if (inP) {
    if (live) return null; // Updated / Unchanged, decided by prices
    if (inLD) return STATUS.RELISTED_DISC;
    if (inA) return STATUS.RELISTED_ARCH;
    return STATUS.NEW;
  }
  if (inLD && isBundle(sku)) return STATUS.BUNDLE;
  if (live) return STATUS.MISSING;
  if (inLD) return STATUS.DISCONTINUED;
  return STATUS.ARCHIVED;
}

function bpStateFor({ inLD, inL, inA, split }: Omit<Membership, 'inP' | 'live' | 'sku'>): string {
  const s: string[] = [];
  if (inLD) s.push(split ? (inL ? 'Live' : 'Discontinued') : 'Live/Discontinued');
  else if (inL) s.push('Live');
  if (inA) s.push('Archived');
  return s.join(' + ');
}

/** Give every SKU in any set exactly one status. */
export function classify({ P, LD, L, A }: Files): ClassifyResult {
  const p = keys(P), ld = keys(LD), l = keys(L), a = keys(A);
  const split = Boolean(L);
  const all = new Set([...p.keys(), ...ld.keys(), ...l.keys(), ...a.keys()]);

  const rows: ClassifiedRow[] = [];
  for (const sku of all) {
    const inP = p.has(sku), inLD = ld.has(sku), inL = l.has(sku), inA = a.has(sku);
    const live = split ? inLD && inL : inLD;

    // Current prices and product details come from Brightpearl: default export
    // first, then Live, then Archived. New SKUs fall back to the price list.
    const bpRec = ld.get(sku) ?? l.get(sku) ?? a.get(sku) ?? null;
    const bpSet: BpSetKey | null = inLD ? 'LD' : inL ? 'L' : inA ? 'A' : null;
    const bpFile = bpSet ? { LD, L, A }[bpSet] : null;
    const pRec = p.get(sku) ?? null;
    const fields = comparableFields(P, bpFile);

    const decided = statusFor({ inP, inLD, inL, inA, live, sku, split });
    let changed: PriceField[] = [];
    if (pRec && bpRec) changed = changedFields(pRec, bpRec, fields);
    const status: Status = decided ?? (changed.length ? STATUS.UPDATED : STATUS.UNCHANGED);

    const info = bpRec?.fields ?? {};
    const current = {} as Prices, next = {} as Prices;
    for (const f of PRICE_FIELDS) {
      current[f] = bpRec ? ((bpRec.fields[f] as number | null | undefined) ?? null) : null;
      next[f] = pRec ? ((pRec.fields[f] as number | null | undefined) ?? null) : null;
    }

    rows.push({
      sku,
      status,
      hidden: HIDDEN_BY_DEFAULT.has(status),
      inP, inLD, inL, inA,
      bpState: bpStateFor({ inLD, inL, inA, split }),
      bpSet, // which export the current prices and details came from
      bundle: isBundle(sku),
      productId: info.productId ?? '',
      itemName: String(info.itemName ?? ''),
      brand: String(info.brand ?? ''),
      productType: String(info.productType ?? ''),
      onHand: (info.onHand as number | null | undefined) ?? null,
      current,
      next,
      comparedFields: fields,
      changedFields: changed,
      duplicates: {
        P: pRec?.dup ?? null,
        LD: ld.get(sku)?.dup ?? null,
        L: l.get(sku)?.dup ?? null,
        A: a.get(sku)?.dup ?? null,
      },
      skuRaw: (pRec ?? bpRec)!.skuRaw,
    });
  }

  const counts: Record<string, number> = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0]));
  for (const r of rows) counts[r.status]++;
  rows.sort((x, y) => STATUS_ORDER.indexOf(x.status as Status) - STATUS_ORDER.indexOf(y.status as Status) || x.sku.localeCompare(y.sku));
  return { rows, counts, split };
}
