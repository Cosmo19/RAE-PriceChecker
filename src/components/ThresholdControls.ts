// Amber / red threshold sliders and the switches above the table.

import type { FlagOptions } from '../lib/types';

export interface ThresholdHandlers {
  /** Thresholds or "sells below cost" changed (called at most once per frame while dragging). */
  onOptions: (opts: FlagOptions) => void;
  onShowUnchanged: (on: boolean) => void;
  onShowHidden: (on: boolean) => void;
}

const sw = (id: string, label: string) =>
  `<label class="switch"><input type="checkbox" id="${id}" /><span></span>${label}</label>`;

export class ThresholdControls {
  constructor(el: HTMLElement, initial: FlagOptions, handlers: ThresholdHandlers) {
    const opts: FlagOptions = { ...initial };
    el.className = 'panel mb-2 flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-2';
    el.innerHTML = `
      <div class="w-52">
        <label for="amber" class="block text-xs">Amber at <strong><span data-val="amber"></span>%</strong></label>
        <input type="range" class="w-full" id="amber" min="0.5" max="30" step="0.5" />
      </div>
      <div class="w-52">
        <label for="red" class="block text-xs">Red at <strong><span data-val="red"></span>%</strong></label>
        <input type="range" class="w-full" id="red" min="1" max="100" step="1" />
      </div>
      ${sw('below-cost', 'Flag sells below cost')}
      <div class="h-6 w-px bg-slate-200"></div>
      ${sw('show-unchanged', 'Show Unchanged')}
      ${sw('show-hidden', 'Show Discontinued / Archived not on price list')}`;

    const input = (id: string) => el.querySelector<HTMLInputElement>(`#${id}`)!;
    const amber = input('amber'), red = input('red');
    const show = () => {
      el.querySelector('[data-val=amber]')!.textContent = String(opts.amber);
      el.querySelector('[data-val=red]')!.textContent = String(opts.red);
    };
    amber.value = String(opts.amber);
    red.value = String(opts.red);
    show();

    // Re-flag live while dragging, at most once per frame.
    let pending = false;
    const changed = () => {
      show();
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        handlers.onOptions({ ...opts });
      });
    };
    amber.addEventListener('input', () => {
      opts.amber = Number(amber.value);
      if (opts.amber > opts.red) red.value = String((opts.red = opts.amber));
      changed();
    });
    red.addEventListener('input', () => {
      opts.red = Number(red.value);
      if (opts.red < opts.amber) amber.value = String((opts.amber = opts.red));
      changed();
    });
    input('below-cost').addEventListener('change', (e) => {
      opts.sellsBelowCost = (e.target as HTMLInputElement).checked;
      handlers.onOptions({ ...opts });
    });
    input('show-unchanged').addEventListener('change', (e) => handlers.onShowUnchanged((e.target as HTMLInputElement).checked));
    input('show-hidden').addEventListener('change', (e) => handlers.onShowHidden((e.target as HTMLInputElement).checked));
  }
}
