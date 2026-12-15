// Headline cards (errors, warnings, median cost change) and one card per status.
// Clicking a card filters the table to it; clicking again clears the filter.

import { STATUS, STATUS_ORDER, HIDDEN_BY_DEFAULT, type Status } from '../lib/classify';
import type { Severity } from '../lib/types';
import { STATUS_STYLE, type StatusStyle } from './ResultsTable';
import { nf } from './dom';

export interface SummaryState {
  counts: Record<string, number>;
  errors: number;
  warns: number;
  medianGbpPct: number | null;
  statusFilter: Status | null;
  severityFilter: Severity | null;
  showHidden: boolean;
  showUnchanged: boolean;
}

interface CardProps {
  label: string;
  value: string;
  style: StatusStyle;
  attrs?: string;
  active?: boolean;
  muted?: boolean;
  isStatic?: boolean;
}

const card = ({ label, value, style, attrs = '', active = false, muted = false, isStatic = false }: CardProps) =>
  `<div class="sum-card accent-${style} ${active ? 'active' : ''} ${muted ? 'muted' : ''} ${isStatic ? 'static' : ''}" ${attrs}>
     <div class="lbl">${label}</div><div class="count">${value}</div>
   </div>`;

export class SummaryCards {
  private readonly headline: HTMLElement;
  private readonly statuses: HTMLElement;

  constructor(
    el: HTMLElement,
    handlers: { onStatus: (s: Status) => void; onSeverity: (s: Severity) => void },
  ) {
    el.innerHTML = `
      <div class="mb-2 flex flex-wrap gap-2" data-part="headline"></div>
      <div class="mb-3 flex flex-wrap gap-2" data-part="statuses"></div>`;
    this.headline = el.querySelector('[data-part=headline]')!;
    this.statuses = el.querySelector('[data-part=statuses]')!;
    el.addEventListener('click', (e) => {
      const c = (e.target as Element).closest<HTMLElement>('.sum-card');
      if (!c || c.classList.contains('static')) return;
      if (c.dataset.status) handlers.onStatus(c.dataset.status as Status);
      if (c.dataset.severity) handlers.onSeverity(c.dataset.severity as Severity);
    });
  }

  render(s: SummaryState): void {
    const med = s.medianGbpPct == null ? '–' : `${s.medianGbpPct > 0 ? '+' : ''}${s.medianGbpPct.toFixed(1)}%`;
    this.headline.innerHTML = [
      card({ label: 'Rows with errors', value: nf(s.errors), style: 'danger', attrs: 'data-severity="error" title="Click to filter"', active: s.severityFilter === 'error' }),
      card({ label: 'Rows with warnings', value: nf(s.warns), style: 'warning', attrs: 'data-severity="warn" title="Click to filter"', active: s.severityFilter === 'warn' }),
      card({ label: 'Median cost Δ%', value: med, style: 'secondary', isStatic: true, attrs: 'title="Across all SKUs with a current and new cost (GBP cost, or EUR cost where there is no GBP cost)"' }),
    ].join('');

    this.statuses.innerHTML = STATUS_ORDER.filter((st) => s.counts[st] > 0 || !HIDDEN_BY_DEFAULT.has(st))
      .map((st) =>
        card({
          label: st,
          value: nf(s.counts[st]),
          style: STATUS_STYLE[st],
          attrs: `data-status="${st}" title="Click to filter"`,
          active: s.statusFilter === st,
          muted: s.statusFilter == null && (HIDDEN_BY_DEFAULT.has(st) ? !s.showHidden : st === STATUS.UNCHANGED && !s.showUnchanged),
        }),
      )
      .join('');
  }
}
