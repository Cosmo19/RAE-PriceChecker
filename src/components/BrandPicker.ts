// Brand dropdown. The price list has no brand column, so the brand to fetch
// from the product API is chosen here (or picked from the filename).

import BRANDS from '../lib/brands.json';
import { esc } from './dom';

const DEFAULT_HINT = 'The price list has no brand column, so choose the brand to compare against.';
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The brand a filename names, or null. Longest match wins ("Black Diamond" over "Black"). */
export function suggestBrand(filename: string, brands: readonly string[] = BRANDS): string | null {
  const name = squash(filename);
  let best: string | null = null;
  for (const b of brands) {
    const k = squash(b);
    if (k.length >= 3 && name.includes(k) && (!best || k.length > squash(best).length)) best = b;
  }
  return best;
}

export class BrandPicker {
  private readonly select: HTMLSelectElement;
  private readonly hint: HTMLElement;
  private chosenByUser = false;

  constructor(el: HTMLElement, onChange: () => void) {
    el.classList.add('panel', 'p-4');
    el.innerHTML = `
      <label for="brand" class="mb-1 block text-sm font-semibold">Brand</label>
      <select id="brand" class="select w-full sm:w-80">
        <option value="">Choose a brand…</option>
        ${BRANDS.map((b) => `<option>${esc(b)}</option>`).join('')}
      </select>
      <p class="mt-1 text-xs text-slate-500">${DEFAULT_HINT}</p>`;
    this.select = el.querySelector('select')!;
    this.hint = el.querySelector('p')!;
    this.select.addEventListener('change', () => {
      this.chosenByUser = true;
      this.hint.textContent = this.select.value ? '' : DEFAULT_HINT;
      onChange();
    });
  }

  get value(): string | null {
    return this.select.value || null;
  }

  /** Pre-select the brand a filename names, unless the user has already chosen one. */
  suggestFrom(filename: string): void {
    const brand = suggestBrand(filename);
    if (!brand || this.chosenByUser) return;
    this.select.value = brand;
    this.hint.textContent = 'Picked from the filename. Change it if it is wrong.';
  }
}
