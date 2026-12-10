// Brands to compare against. The price list has no brand column, so they are ticked
// here (the brand the filename names is ticked for you). Several can be ticked.

import BRANDS from '../lib/brands.json';
import { MultiSelect, selectionLabel } from './MultiSelect';

const HINT = 'The price list has no brand column, so choose the brands (or suppliers below) to compare against.';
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

/** What the closed dropdown shows for the ticked brands. */
export const brandLabel = (brands: readonly string[]): string => selectionLabel(brands, ['brand', 'brands']);

export class BrandPicker {
  private readonly ms: MultiSelect;

  constructor(
    el: HTMLElement,
    private readonly onChange: () => void,
  ) {
    this.ms = new MultiSelect(el, { id: 'brand', label: 'Brands', noun: ['brand', 'brands'], hint: HINT, options: BRANDS, onChange });
  }

  /** The ticked brands, in list order. */
  get value(): string[] {
    return this.ms.value;
  }

  /** Tick the brand a filename names, unless the user has already chosen brands. */
  suggestFrom(filename: string): void {
    const brand = suggestBrand(filename);
    if (!brand || this.ms.chosenByUser) return;
    this.ms.setValue([brand]);
    this.ms.setHint('Picked from the filename. Change it if it is wrong, or tick more brands.');
    this.onChange();
  }
}
