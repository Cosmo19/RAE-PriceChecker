// Classified rows -> flat rows for the table and summary. Pure: no DOM.
// Flat fields (gbpCost_pct rather than current.gbpCost) keep the table's
// sorting, filtering and formatting cheap.

import { PRICE_FIELDS } from './config';
import { comparePrice, flagRow, flagContext, highestSeverity, median, DEFAULT_OPTIONS } from './flags';
import type { ClassifyResult, Files, FlagOptions, ViewRow } from './types';

/** One flat row per classified row. Prices and changes do not depend on thresholds; flags are added by applyFlags. */
export function buildRows(result: ClassifyResult): ViewRow[] {
  return result.rows.map((r) => {
    const row = {
      sku: r.sku,
      status: r.status,
      hidden: r.hidden,
      bpState: r.bpState,
      itemName: r.itemName,
      productType: r.productType,
      onHand: r.onHand,
      brand: r.brand,
      changedFields: r.changedFields,
      _src: r,
      flags: [],
      flagNames: [],
      flagText: '',
      severity: null,
      severityRank: 0,
    } as unknown as ViewRow;
    const matched = r.inP && r.bpSet != null;
    for (const f of PRICE_FIELDS) {
      const c = matched && r.comparedFields.includes(f) ? comparePrice(r.current[f], r.next[f]) : null;
      row[`${f}_cur`] = r.current[f];
      row[`${f}_new`] = r.next[f];
      row[`${f}_diff`] = c ? c.diff : null;
      row[`${f}_pct`] = c ? c.pct : null;
    }
    return row;
  });
}

/** (Re)compute flags in place; cheap enough to run on every slider move. */
export function applyFlags(rows: ViewRow[], files: Files, opts: FlagOptions = DEFAULT_OPTIONS): ViewRow[] {
  const ctx = flagContext(files);
  for (const row of rows) {
    const flags = flagRow(row._src, ctx, opts);
    row.flags = flags;
    row.flagNames = flags.map((f) => f.flag);
    row.flagText = flags.map((f) => f.flag).join(', ');
    row.severity = highestSeverity(flags);
    row.severityRank = row.severity === 'error' ? 2 : row.severity === 'warn' ? 1 : 0;
  }
  return rows;
}

/** A row's cost change: GBP cost, or EUR cost when there is no GBP one (a price list in euros). */
export const costPct = (r: ViewRow): number | null => r.gbpCost_pct ?? r.eurCost_pct;

/** Largest absolute cost change first; rows without a % change last. */
export function defaultOrder(rows: ViewRow[]): ViewRow[] {
  return rows.slice().sort((a, b) => {
    const x = costPct(a), y = costPct(b);
    if (x == null && y == null) return b.severityRank - a.severityRank || a.sku.localeCompare(b.sku);
    if (x == null) return 1;
    if (y == null) return -1;
    return Math.abs(y) - Math.abs(x);
  });
}

export function summarise(rows: ViewRow[]): { errors: number; warns: number; medianGbpPct: number | null } {
  let errors = 0, warns = 0;
  for (const r of rows) {
    if (r.severity === 'error') errors++;
    else if (r.severity === 'warn') warns++;
  }
  return { errors, warns, medianGbpPct: median(rows.map(costPct)) };
}
