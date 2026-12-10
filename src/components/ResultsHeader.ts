// Line under "Results" saying what the product API returned, plus any warnings.

import { setSummary } from '../lib/classify';
import type { Files } from '../lib/types';
import { esc, nf } from './dom';

export interface FetchSummary {
  /** The brands chosen for the run. */
  brands: string[];
  /** Products returned for the chosen brands, in all. */
  brandProducts: number;
  /** Products returned per chosen brand. */
  perBrand: Record<string, number>;
  /** Price-list SKUs found under another brand. */
  otherBrandSkus: number;
  /** Brand products per Brightpearl status. */
  statusCounts: Record<string, number>;
  unknownStatuses: string[];
  /** Price-list SKUs that could not be looked up (contain "," or "%"). */
  skipped: number;
}

export class ResultsHeader {
  constructor(
    private readonly metaEl: HTMLElement,
    private readonly warningsEl: HTMLElement,
  ) {}

  render(m: FetchSummary, files: Files): void {
    const order = ['LIVE', 'DISCONTINUED', 'ARCHIVED', ...m.unknownStatuses];
    const byStatus = order
      .filter((k) => m.statusCounts[k])
      .map((k) => `${k.charAt(0)}${k.slice(1).toLowerCase()} ${nf(m.statusCounts[k])}`)
      .join(', ');
    const perBrand = m.brands.length > 1 ? ` [${m.brands.map((b) => `${b} ${nf(m.perBrand[b] ?? 0)}`).join(', ')}]` : '';
    this.metaEl.textContent = `${m.brands.join(', ')}: ${nf(m.brandProducts)} Brightpearl products${byStatus ? ` (${byStatus})` : ''}${perBrand}`;

    const warnings: Array<['warn' | 'info', string]> = [];
    const none = m.brands.filter((b) => !m.perBrand[b]);
    if (none.length) {
      const which = none.length === 1 ? `the brand "${none[0]}"` : `the brands ${none.map((b) => `"${b}"`).join(', ')}`;
      warnings.push(['warn', `Brightpearl returned no products for ${which}. Check the brand is right: every price-list SKU not found elsewhere shows as New.`]);
    }
    if (m.otherBrandSkus) {
      warnings.push(['info', `${nf(m.otherBrandSkus)} price-list SKU(s) were found in Brightpearl under another brand. They are compared as normal and flagged "Brand".`]);
    }
    if (m.unknownStatuses.length) {
      warnings.push(['warn', `Unrecognised Brightpearl status: ${m.unknownStatuses.join(', ')}. Those products are treated as Discontinued.`]);
    }
    if (m.skipped) {
      warnings.push(['warn', `${nf(m.skipped)} price-list SKU(s) contain "," or "%" and could not be looked up under other brands.`]);
    }
    for (const w of setSummary(files).warnings) {
      if (w.level === 'warn' && !/Brand varies/.test(w.text)) warnings.push(['warn', w.text]);
    }
    this.warningsEl.innerHTML = warnings
      .map(([level, text]) => `<div class="alert ${level === 'warn' ? 'alert-warn' : 'alert-info'}">${esc(text)}</div>`)
      .join('');
  }
}
