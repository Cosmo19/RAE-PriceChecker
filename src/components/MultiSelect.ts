// A dropdown of checkboxes with a search box, used for brands and suppliers.
// Ticked items show in the closed dropdown and as removable tags underneath.

import { esc } from './dom';

export interface MultiSelectOptions {
  /** Prefix for element ids, e.g. "brand" gives #brand-toggle and #brand-menu. */
  id: string;
  /** Heading above the dropdown, e.g. "Brands". */
  label: string;
  /** Singular and plural nouns for the closed dropdown, e.g. ["brand", "brands"]. */
  noun: [string, string];
  /** Hint under the dropdown while nothing is ticked. */
  hint: string;
  options?: readonly string[];
  onChange: () => void;
}

/** What the closed dropdown shows for the ticked items. */
export function selectionLabel(items: readonly string[], [, plural]: [string, string]): string {
  if (!items.length) return `Choose ${plural}…`;
  if (items.length <= 2) return items.join(', ');
  return `${items.length} ${plural}`;
}

const CHEVRON = `<svg class="chevron size-3 shrink-0 fill-slate-500 transition-transform duration-200" viewBox="0 0 512 512" aria-hidden="true"><path d="M511 138.2c-3-13.8-11.2-23.1-25.2-27-15.3-4.3-28 .4-38.8 11.3-41.9 42-83.7 84.1-125.5 126.2-21 21-42.2 41.9-65.4 65L64.7 122.3c-16-16-38.8-16.9-53.6-2.8s-15 38 .6 53.7C83.9 245.8 156.4 318.3 229 390.5c15.8 15.7 38 16.1 53.5.6 73-72.5 145.7-145.2 218.2-218.1 9.5-9.6 13.3-21.4 10.3-34.8"/></svg>`;
const CHECK = `<svg class="size-3 text-white opacity-0 group-has-[input:checked]:opacity-100" viewBox="0 0 12 10" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 5l3 3 7-7"/></svg>`;

export class MultiSelect {
  private readonly toggle: HTMLButtonElement;
  private readonly toggleText: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly list: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly chips: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly chosen = new Set<string>();
  private options: readonly string[] = [];
  private status: string | null = null;
  /** True once the user has ticked or unticked anything. */
  chosenByUser = false;

  constructor(
    el: HTMLElement,
    private readonly o: MultiSelectOptions,
  ) {
    const id = o.id;
    el.innerHTML = `
      <label for="${id}-toggle" class="mb-1 block text-sm font-semibold">${esc(o.label)}</label>
      <div class="ms-dd relative">
        <button type="button" id="${id}-toggle" class="ms-toggle form-control flex w-full cursor-pointer items-center justify-between gap-2 text-left disabled:cursor-not-allowed"
                aria-haspopup="true" aria-expanded="false" aria-controls="${id}-menu">
          <span class="truncate"></span>${CHEVRON}
        </button>
        <div id="${id}-menu" class="absolute right-0 left-0 z-20 mt-1 hidden rounded-md border border-slate-300 bg-white p-2 text-sm shadow-lg">
          <input type="search" class="field mb-2 w-full" placeholder="Search ${esc(o.noun[1])}" aria-label="Search ${esc(o.noun[1])}" />
          <ul class="relative max-h-64 overflow-y-auto overscroll-contain" role="group" aria-label="${esc(o.label)}"></ul>
          <p class="hidden p-2 text-slate-500">No ${esc(o.noun[0])} matches.</p>
          <div class="mt-2 flex justify-between border-t border-slate-200 pt-2">
            <button type="button" class="btn btn-outline" data-action="clear">Clear</button>
            <button type="button" class="btn btn-primary" data-action="done">Done</button>
          </div>
        </div>
      </div>
      <div class="chips mt-2 flex flex-wrap gap-1.5 empty:hidden"></div>
      <p class="hint mt-1 text-xs text-slate-500 empty:hidden">${esc(o.hint)}</p>`;

    this.toggle = el.querySelector('.ms-toggle')!;
    this.toggleText = this.toggle.querySelector('span')!;
    this.menu = el.querySelector(`#${id}-menu`)!;
    this.search = this.menu.querySelector('input[type=search]')!;
    this.list = this.menu.querySelector('ul')!;
    this.empty = this.menu.querySelector('p')!;
    this.chips = el.querySelector('.chips')!;
    this.hintEl = el.querySelector('.hint')!;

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
    const dd = el.querySelector('.ms-dd')!;
    document.addEventListener('click', (e) => {
      if (this.isOpen && !dd.contains(e.target as Node)) this.close();
    });

    this.setOptions(o.options ?? []);
  }

  /** The ticked items, in list order. */
  get value(): string[] {
    return this.options.filter((v) => this.chosen.has(v));
  }

  /** Replace the list. Ticked items no longer in it are dropped. */
  setOptions(options: readonly string[]): void {
    this.options = options;
    for (const v of [...this.chosen]) if (!options.includes(v)) this.chosen.delete(v);
    this.list.innerHTML = options
      .map(
        (v, i) => `
        <li data-key="${esc(v.toLowerCase())}">
          <label class="group relative flex cursor-pointer items-center gap-3 rounded-md p-2 text-slate-800 transition-colors hover:bg-slate-100 hover:text-slate-900">
            <input id="${this.o.id}-${i}" type="checkbox" class="sr-only" value="${esc(v)}" />
            <span class="flex size-4 shrink-0 items-center justify-center rounded bg-white outline-1 outline-slate-300
                         group-has-[input:checked]:bg-rae group-has-[input:checked]:outline-rae
                         group-has-[input:focus-visible]:outline-2 group-has-[input:focus-visible]:outline-rae" aria-hidden="true">${CHECK}</span>
            <span>${esc(v)}</span>
          </label>
        </li>`,
      )
      .join('');
    this.render();
  }

  /** Tick exactly these items (without counting as the user's choice). */
  setValue(items: readonly string[]): void {
    this.chosen.clear();
    for (const v of items) if (this.options.includes(v)) this.chosen.add(v);
    this.render();
  }

  /** Show a message in place of the dropdown's text (e.g. "Loading…") and disable it; null restores it. */
  setStatus(text: string | null): void {
    this.status = text;
    this.toggle.disabled = text != null;
    if (text != null) this.close();
    this.render();
  }

  setHint(text: string): void {
    this.hintEl.textContent = text;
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

  private close(refocus = false): void {
    this.menu.classList.add('hidden');
    this.toggle.setAttribute('aria-expanded', 'false');
    if (refocus) this.toggle.focus();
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

  private filter(): void {
    const q = this.search.value.trim().toLowerCase();
    let shown = 0;
    for (const li of this.list.children as HTMLCollectionOf<HTMLElement>) {
      const hit = !q || li.dataset.key!.includes(q);
      li.hidden = !hit;
      if (hit) shown++;
    }
    this.empty.classList.toggle('hidden', shown > 0);
  }

  private changed(): void {
    this.chosenByUser = true;
    this.render();
    this.hintEl.textContent = this.chosen.size ? '' : this.o.hint;
    this.o.onChange();
  }

  private render(): void {
    const items = this.value;
    this.toggleText.textContent = this.status ?? selectionLabel(items, this.o.noun);
    this.toggleText.classList.toggle('text-slate-500', this.status != null || !items.length);
    for (const box of this.list.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) box.checked = this.chosen.has(box.value);
    this.chips.innerHTML = items
      .map(
        (v) => `<span class="inline-flex items-center gap-1 rounded-md border border-rae/40 bg-green-50 py-0.5 pr-1 pl-2 text-xs font-medium text-green-900">
          ${esc(v)}<button type="button" class="rounded px-1 text-green-900/70 hover:bg-green-100 hover:text-green-900" data-remove="${esc(v)}" aria-label="Remove ${esc(v)}">×</button>
        </span>`,
      )
      .join('');
  }
}
