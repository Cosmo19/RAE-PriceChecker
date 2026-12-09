// Line under "Results" saying what the product API returned, plus any warnings.

import { setSummary } from '../lib/classify';
import type { Files } from '../lib/types';
import { esc, nf } from './dom';

export interface FetchSummary {
  brand: string;
  /** Products returned for the brand. */
  brandProducts: number;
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
    this.metaEl.textContent = `${m.brand}: ${nf(m.brandProducts)} Brightpearl products${byStatus ? ` (${byStatus})` : ''}`;

    const warnings: Array<['warn' | 'info', string]> = [];
    if (!m.brandProducts) {
      warnings.push(['warn', `Brightpearl returned no products for the brand "${m.brand}". Check the brand is right: every price-list SKU not found elsewhere shows as New.`]);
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
