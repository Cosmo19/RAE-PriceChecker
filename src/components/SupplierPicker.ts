// Suppliers to compare against, as well as or instead of brands. The names come from
// src/lib/suppliers.csv when it exists (see lib/suppliers.ts); otherwise, since the
// product API has no supplier list, from the products themselves (fetchSupplierNames).

import { fetchSupplierNames } from '../lib/api';
import { BUNDLED_SUPPLIERS } from '../lib/suppliers';
import { MultiSelect } from './MultiSelect';

const HINT = "Optional. Products whose primary supplier is ticked are compared too, whatever their brand.";

export class SupplierPicker {
  private readonly ms: MultiSelect;

  constructor(el: HTMLElement, onChange: () => void) {
    this.ms = new MultiSelect(el, { id: 'supplier', label: 'Suppliers', noun: ['supplier', 'suppliers'], hint: HINT, onChange });
    if (BUNDLED_SUPPLIERS) this.ms.setOptions(BUNDLED_SUPPLIERS);
    else void this.load();
  }

  /** The ticked suppliers, in list order. */
  get value(): string[] {
    return this.ms.value;
  }

  private async load(): Promise<void> {
    this.ms.setStatus('Loading suppliers…');
    try {
      const names = await fetchSupplierNames();
      this.ms.setOptions(names);
      this.ms.setStatus(names.length ? null : 'No suppliers found');
    } catch (err) {
      console.error(err);
      this.ms.setStatus('Suppliers could not be loaded');
      this.ms.setHint(`${(err as Error).message} Brands still work.`);
    }
  }
}
