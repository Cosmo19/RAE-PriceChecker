// Line under "Results" saying what the product API returned, plus any warnings.

import { setSummary } from '../lib/classify';
import type { Files } from '../lib/types';
import { esc, nf } from './dom';

export interface FetchSummary {
  /** The brands chosen for the run. */
  brands: string[];
  /** The suppliers chosen for the run. */
  suppliers: string[];
  /** Products returned for the chosen brands and suppliers, in all (each counted once). */
  brandProducts: number;
  /** Products returned per chosen brand. */
  perBrand: Record<string, number>;
  /** Products returned per chosen supplier. */
  perSupplier: Record<string, number>;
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
    const sources = [...m.brands.map((b) => [b, m.perBrand[b] ?? 0] as const), ...m.suppliers.map((s) => [`supplier ${s}`, m.perSupplier[s] ?? 0] as const)];
    const scope = [m.brands.join(', '), m.suppliers.length ? `supplier${m.suppliers.length > 1 ? 's' : ''} ${m.suppliers.join(', ')}` : ''].filter(Boolean).join('; ');
    const breakdown = sources.length > 1 ? ` [${sources.map(([name, n]) => `${name} ${nf(n)}`).join(', ')}]` : '';
    this.metaEl.textContent = `${scope}: ${nf(m.brandProducts)} Brightpearl products${byStatus ? ` (${byStatus})` : ''}${breakdown}`;

    const warnings: Array<['warn' | 'info', string]> = [];
    const quote = (xs: string[]) => xs.map((x) => `"${x}"`).join(', ');
    const noBrand = m.brands.filter((b) => !m.perBrand[b]);
    const noSupplier = m.suppliers.filter((s) => !m.perSupplier[s]);
    if (noBrand.length || noSupplier.length) {
      const which = [
        noBrand.length ? `the brand${noBrand.length > 1 ? 's' : ''} ${quote(noBrand)}` : '',
        noSupplier.length ? `the supplier${noSupplier.length > 1 ? 's' : ''} ${quote(noSupplier)}` : '',
      ].filter(Boolean).join(' or ');
      warnings.push(['warn', `Brightpearl returned no products for ${which}. Check the choice is right: every price-list SKU not found elsewhere shows as New.`]);
    }
    if (m.otherBrandSkus) {
      warnings.push(['info', `${nf(m.otherBrandSkus)} price-list SKU(s) were found in Brightpearl outside the chosen brands and suppliers. They are compared as normal and flagged "Brand".`]);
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
