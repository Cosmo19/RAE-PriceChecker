// Brand dropdown with checkboxes. The price list has no brand column, so the brands to
// fetch from the product API are ticked here (or the one the filename names is ticked
// for you). Several brands can be ticked: their products are fetched together.

import BRANDS from '../lib/brands.json';
import { esc } from './dom';

const DEFAULT_HINT = 'The price list has no brand column, so choose the brand or brands to compare against.';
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
export function brandLabel(brands: readonly string[]): string {
  if (!brands.length) return 'Choose brands…';
  if (brands.length <= 2) return brands.join(', ');
  return `${brands.length} brands`;
}

const CHEVRON = `<svg class="chevron size-3 shrink-0 fill-slate-500 transition-transform duration-200" viewBox="0 0 512 512" aria-hidden="true"><path d="M511 138.2c-3-13.8-11.2-23.1-25.2-27-15.3-4.3-28 .4-38.8 11.3-41.9 42-83.7 84.1-125.5 126.2-21 21-42.2 41.9-65.4 65L64.7 122.3c-16-16-38.8-16.9-53.6-2.8s-15 38 .6 53.7C83.9 245.8 156.4 318.3 229 390.5c15.8 15.7 38 16.1 53.5.6 73-72.5 145.7-145.2 218.2-218.1 9.5-9.6 13.3-21.4 10.3-34.8"/></svg>`;
const CHECK = `<svg class="size-3 text-white opacity-0 group-has-[input:checked]:opacity-100" viewBox="0 0 12 10" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 5l3 3 7-7"/></svg>`;

export class BrandPicker {
  private readonly toggle: HTMLButtonElement;
  private readonly toggleText: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly list: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly chips: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly chosen = new Set<string>();
  private chosenByUser = false;

  constructor(
    el: HTMLElement,
    private readonly onChange: () => void,
  ) {
    el.innerHTML = `
      <label for="brand-toggle" class="mb-1 block text-sm font-semibold">Brands</label>
      <div class="brand-dd relative">
        <button type="button" id="brand-toggle" class="form-control flex w-full cursor-pointer items-center justify-between gap-2 text-left"
                aria-haspopup="true" aria-expanded="false" aria-controls="brand-menu">
          <span class="truncate"></span>${CHEVRON}
        </button>
        <div id="brand-menu" class="absolute right-0 left-0 z-20 mt-1 hidden rounded-md border border-slate-300 bg-white p-2 text-sm shadow-lg">
          <input type="search" class="field mb-2 w-full" placeholder="Search brands" aria-label="Search brands" />
          <ul class="relative max-h-64 overflow-y-auto overscroll-contain" role="group" aria-label="Brands">
            ${BRANDS.map(
              (b, i) => `
              <li data-brand="${esc(b.toLowerCase())}">
                <label class="group relative flex cursor-pointer items-center gap-3 rounded-md p-2 text-slate-800 transition-colors hover:bg-slate-100 hover:text-slate-900">
                  <input id="brand-${i}" type="checkbox" class="sr-only" value="${esc(b)}" />
                  <span class="flex size-4 shrink-0 items-center justify-center rounded bg-white outline-1 outline-slate-300
                               group-has-[input:checked]:bg-rae group-has-[input:checked]:outline-rae
                               group-has-[input:focus-visible]:outline-2 group-has-[input:focus-visible]:outline-rae" aria-hidden="true">${CHECK}</span>
                  <span>${esc(b)}</span>
                </label>
              </li>`,
            ).join('')}
          </ul>
          <p class="hidden p-2 text-slate-500">No brand matches.</p>
          <div class="mt-2 flex justify-between border-t border-slate-200 pt-2">
            <button type="button" class="btn btn-outline" data-action="clear">Clear</button>
            <button type="button" class="btn btn-primary" data-action="done">Done</button>
          </div>
        </div>
      </div>
      <div class="chips mt-2 flex flex-wrap gap-1.5"></div>
      <p class="hint mt-1 text-xs text-slate-500">${DEFAULT_HINT}</p>`;

    this.toggle = el.querySelector('#brand-toggle')!;
    this.toggleText = this.toggle.querySelector('span')!;
    this.menu = el.querySelector('#brand-menu')!;
    this.search = this.menu.querySelector('input[type=search]')!;
    this.list = this.menu.querySelector('ul')!;
    this.empty = this.menu.querySelector('p')!;
    this.chips = el.querySelector('.chips')!;
    this.hint = el.querySelector('.hint')!;

    this.toggle.addEventListener('click', () => (this.isOpen ? this.close() : this.open()));
    this.search.addEventListener('input', () => this.filter());
    this.list.addEventListener('change', (e) => {
      const box = e.target as HTMLInputElement;
      if (box.checked) this.chosen.add(box.value);
      else this.chosen.delete(box.value);
      this.changed();
    });
    this.menu.querySelector('[data-action=clear]')!.addEventListener('click', () => {
      this.chosen.clear();
      this.changed();
      this.search.focus({ preventScroll: true });
    });
    this.menu.querySelector('[data-action=done]')!.addEventListener('click', () => this.close(true));
    this.chips.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-remove]');
      if (!btn) return;
      this.chosen.delete(btn.dataset.remove!);
      this.changed();
    });

    // Escape closes and returns focus to the toggle; a click outside closes.
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen) {
        e.preventDefault();
        this.close(true);
      }
    });
    document.addEventListener('click', (e) => {
      if (this.isOpen && !el.querySelector('.brand-dd')!.contains(e.target as Node)) this.close();
    });

    this.render();
  }

  /** The ticked brands, in list order. */
  get value(): string[] {
    return BRANDS.filter((b) => this.chosen.has(b));
  }

  /** Tick the brand a filename names, unless the user has already chosen brands. */
  suggestFrom(filename: string): void {
    const brand = suggestBrand(filename);
    if (!brand || this.chosenByUser) return;
    this.chosen.clear();
    this.chosen.add(brand);
    this.render();
    this.hint.textContent = 'Picked from the filename. Change it if it is wrong, or tick more brands.';
    this.onChange();
  }

  private get isOpen(): boolean {
    return !this.menu.classList.contains('hidden');
  }

  private open(): void {
    this.menu.classList.remove('hidden');
    this.toggle.setAttribute('aria-expanded', 'true');
    this.search.value = '';
    this.filter();
    this.fitToWindow();
    this.search.focus({ preventScroll: true });
  }

  /**
   * Keep the open menu inside the window, so it never makes the page longer: open
   * downwards if there is room, else upwards if there is more room there, and shorten
   * the list to whatever space there is.
   */
  private fitToWindow(): void {
    const list = this.list;
    list.style.maxHeight = '';
    this.menu.classList.remove('bottom-full', 'mb-1');
    this.menu.classList.add('mt-1');
    const gap = 12;
    const box = this.toggle.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - gap;
    const above = box.top - gap;
    const chrome = this.menu.offsetHeight - list.offsetHeight; // search box, buttons, padding
    const wanted = this.menu.offsetHeight;
    const up = wanted > below && above > below;
    if (up) {
      this.menu.classList.remove('mt-1');
      this.menu.classList.add('bottom-full', 'mb-1');
    }
    const room = (up ? above : below) - chrome;
    if (wanted - chrome > room) list.style.maxHeight = `${Math.max(room, 120)}px`;
  }

  private close(refocus = false): void {
    this.menu.classList.add('hidden');
    this.toggle.setAttribute('aria-expanded', 'false');
    if (refocus) this.toggle.focus();
  }

  private filter(): void {
    const q = this.search.value.trim().toLowerCase();
    let shown = 0;
    for (const li of this.list.children as HTMLCollectionOf<HTMLElement>) {
      const hit = !q || li.dataset.brand!.includes(q);
      li.hidden = !hit;
      if (hit) shown++;
    }
    this.empty.classList.toggle('hidden', shown > 0);
  }

  private changed(): void {
    this.chosenByUser = true;
    this.render();
    this.hint.textContent = this.chosen.size ? '' : DEFAULT_HINT;
    this.onChange();
  }

  private render(): void {
    const brands = this.value;
    this.toggleText.textContent = brandLabel(brands);
    this.toggleText.classList.toggle('text-slate-500', !brands.length);
    for (const box of this.list.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) box.checked = this.chosen.has(box.value);
    this.chips.innerHTML = brands
      .map(
        (b) => `<span class="inline-flex items-center gap-1 rounded-md border border-rae/40 bg-green-50 py-0.5 pr-1 pl-2 text-xs font-medium text-green-900">
          ${esc(b)}<button type="button" class="rounded px-1 text-green-900/70 hover:bg-green-100 hover:text-green-900" data-remove="${esc(b)}" aria-label="Remove ${esc(b)}">×</button>
        </span>`,
      )
      .join('');
  }
}
