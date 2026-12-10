// Suppliers to compare against, as well as or instead of brands. The product API has
// no list of suppliers, so the names are gathered from the products themselves when
// the page opens (see fetchSupplierNames).

import { fetchSupplierNames } from '../lib/api';
import { MultiSelect } from './MultiSelect';

const HINT = "Optional. Products whose primary supplier is ticked are compared too, whatever their brand.";

export class SupplierPicker {
  private readonly ms: MultiSelect;

  constructor(el: HTMLElement, onChange: () => void) {
    this.ms = new MultiSelect(el, { id: 'supplier', label: 'Suppliers', noun: ['supplier', 'suppliers'], hint: HINT, onChange });
    void this.load();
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
