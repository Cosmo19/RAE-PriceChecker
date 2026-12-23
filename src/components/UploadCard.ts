// The price-list card: drop or browse for a file, read it, show what was found,
// and offer a mapping dropdown for any expected column that is missing.

import { FIELD_LABELS, COLUMN_MAP, COST_FIELDS } from '../lib/config';
import { parseFile } from '../lib/parse';
import { mapColumns, normaliseRows } from '../lib/normalise';
import type { FieldKey, MapResult, NormalisedFile, ParsedSheet } from '../lib/types';
import { esc, nf } from './dom';

interface FileInfo {
  name: string;
  size: number;
  lastModified: number;
}

interface State {
  file: FileInfo | null;
  loading: boolean;
  error: string | null;
  parsed: ParsedSheet | null;
  overrides: Partial<Record<FieldKey, string | null>>;
  map: MapResult | null;
  norm: NormalisedFile | null;
}

const emptyState = (): State => ({ file: null, loading: false, error: null, parsed: null, overrides: {}, map: null, norm: null });

export interface UploadCardOptions {
  /** Called after a file is read, replaced, removed or remapped. */
  onChange: () => void;
  /** Called with the file name once a file has been read. */
  onFileLoaded?: (name: string) => void;
}

export class UploadCard {
  private st: State = emptyState();

  constructor(
    private readonly el: HTMLElement,
    private readonly opts: UploadCardOptions,
  ) {
    this.wireDrop();
    this.render();
  }

  /** The normalised price list, or null while there is no usable file. */
  get priceList(): NormalisedFile | null {
    return this.isValid ? this.st.norm : null;
  }

  get file(): FileInfo | null {
    return this.st.file;
  }

  get isValid(): boolean {
    const { norm, error, map } = this.st;
    return Boolean(norm && !error && map && map.missingRequired.length === 0);
  }

  async load(file: File): Promise<void> {
    this.st = { ...emptyState(), file: { name: file.name, size: file.size, lastModified: file.lastModified }, loading: true };
    this.render();
    try {
      this.st.parsed = parseFile(await file.arrayBuffer());
      this.remap();
    } catch (err) {
      console.error(err);
      this.st.error = (err as Error).message || String(err);
    }
    this.st.loading = false;
    this.render();
    this.opts.onFileLoaded?.(file.name);
    this.opts.onChange();
  }

  private clear(): void {
    this.st = emptyState();
    this.render();
    this.opts.onChange();
  }

  private remap(): void {
    const st = this.st;
    if (!st.parsed) return;
    st.map = mapColumns(st.parsed.headers, 'priceList', st.overrides);
    st.norm = st.map.missingRequired.length ? null : normaliseRows(st.parsed, st.map.mapping);
  }

  private setOverride(field: FieldKey, header: string | null | undefined): void {
    if (header === undefined) delete this.st.overrides[field];
    else this.st.overrides[field] = header;
    this.remap();
    this.render();
    this.opts.onChange();
  }

  // ---------- rendering ----------

  private render(): void {
    const st = this.st;
    let body: string;
    if (!st.file) {
      body = `
        <div class="drop-zone flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 p-10 text-center text-slate-500 hover:border-slate-400">
          <div>Drop the incoming price list here or <span class="text-rae underline">browse</span></div>
          <div class="mt-1 text-xs">.xls, .xlsx or .csv</div>
        </div>`;
    } else if (st.loading) {
      body = `<div class="py-8 text-center"><div class="spinner"></div><div class="mt-2 text-sm">Reading ${esc(st.file.name)}…</div></div>`;
    } else {
      body = this.loadedBody();
    }

    this.el.innerHTML = `
      <div class="flex items-center gap-2 border-b border-slate-200 px-4 py-2">
        <span class="font-semibold">Incoming price list</span>
        <span class="ml-auto rounded bg-rae px-1.5 py-0.5 text-xs font-medium text-white">Required</span>
      </div>
      <div class="p-4">${body}</div>
      <input type="file" class="hidden" accept=".xls,.xlsx,.csv" />`;

    const input = this.el.querySelector<HTMLInputElement>('input[type=file]')!;
    input.addEventListener('change', () => input.files?.[0] && this.load(input.files[0]));
    this.el.querySelector('.drop-zone')?.addEventListener('click', () => input.click());
    this.el.querySelector('[data-action=replace]')?.addEventListener('click', () => input.click());
    this.el.querySelector('[data-action=clear]')?.addEventListener('click', () => this.clear());
    this.el.querySelectorAll<HTMLSelectElement>('select[data-field]').forEach((sel) =>
      sel.addEventListener('change', () => this.setOverride(sel.dataset.field as FieldKey, sel.value || null)),
    );
    this.el.querySelectorAll<HTMLAnchorElement>('[data-unmap]').forEach((a) =>
      a.addEventListener('click', (e) => {
        e.preventDefault();
        this.setOverride(a.dataset.unmap as FieldKey, undefined);
      }),
    );
  }

  private loadedBody(): string {
    const st = this.st;
    const actions = `
      <div class="mt-4 flex gap-2">
        <button class="btn btn-outline" data-action="replace">Replace</button>
        <button class="btn btn-danger" data-action="clear">Remove</button>
      </div>`;
    const name = `<div class="mb-2 font-semibold break-all">${esc(st.file!.name)}</div>`;
    if (st.error || !st.parsed || !st.map) return `${name}<div class="alert alert-error">${esc(st.error)}</div>${actions}`;

    const p = st.parsed;
    const n = st.norm;
    const fmt = (v: number | null | undefined) => (v == null ? '–' : nf(v));
    const dupRows = n ? n.duplicates.reduce((t, d) => t + d.dup!.count - 1, 0) : null;
    const dupDiffer = n ? n.duplicates.filter((d) => d.dup!.pricesDiffer).length : 0;
    const stat = (label: string, value: string | number) => `<dt class="text-slate-500">${label}</dt><dd>${value}</dd>`;
    const stats = `
      <dl class="mb-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        ${stat('Sheet used', `${esc(p.sheetName)}${p.sheetNames.length > 1 ? ` <span class="text-slate-500">(of ${p.sheetNames.length})</span>` : ''}`)}
        ${stat('Header row', p.headerRow)}
        ${stat('Rows', fmt(p.rows.length))}
        ${stat('Unique SKUs', fmt(n?.records.size))}
        ${stat('Blank SKUs (excluded)', fmt(n?.blankSkus))}
        ${stat('Duplicate SKUs', n ? `${fmt(n.duplicates.length)}${n.duplicates.length ? ` <span class="text-slate-500">(${fmt(dupRows)} extra rows)</span>` : ''}${dupDiffer ? `<div class="text-red-700">${dupDiffer} with differing prices</div>` : ''}` : '–')}
      </dl>`;

    const missing = st.map.unmapped;
    const noCost = COST_FIELDS.some((f) => st.map!.missingRequired.includes(f));
    const headerOptions = p.headers.map((h) => `<option value="${esc(h)}">${esc(h)}</option>`).join('');
    const mapping = missing.length
      ? `<div class="mb-1 text-sm font-semibold">Unmapped columns</div>
         ${noCost ? '<div class="alert alert-error mb-2">No cost price found. Choose the column for GBP Cost, EUR Cost or both.</div>' : ''}
         ${missing
           .map((f) => {
             const required = st.map!.missingRequired.includes(f);
             const label = FIELD_LABELS[f as keyof typeof FIELD_LABELS];
             const expected = COLUMN_MAP.priceList[f as keyof typeof COLUMN_MAP.priceList];
             return `<div class="mb-1.5 flex items-center gap-2">
               <label class="grow text-sm ${required ? 'font-semibold text-red-700' : ''}" for="map-${f}">
                 ${esc(label)} <span class="text-slate-500">(“${esc(expected)}”)</span>${required ? (noCost && f !== 'sku' ? ' * (at least one cost)' : ' *') : ' <span class="text-slate-500">– optional</span>'}
               </label>
               <select class="select w-64" id="map-${f}" data-field="${f}"><option value="">— not in file —</option>${headerOptions}</select>
             </div>`;
           })
           .join('')}`
      : '<div class="text-sm text-green-700">All columns mapped.</div>';

    const remapped = (Object.entries(st.overrides) as Array<[FieldKey, string | null]>)
      .filter(([, h]) => h)
      .map(
        ([f, h]) =>
          `<div class="text-xs text-slate-500">${esc(FIELD_LABELS[f as keyof typeof FIELD_LABELS])} ← “${esc(h)}” <a href="#" class="underline" data-unmap="${f}">undo</a></div>`,
      )
      .join('');

    return `${name}${stats}${mapping}${remapped}${actions}`;
  }

  // ---------- drag and drop ----------

  private wireDrop(): void {
    const zone = () => this.el.querySelector('.drop-zone') ?? this.el;
    this.el.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone().classList.add('dragover');
    });
    this.el.addEventListener('dragleave', () => zone().classList.remove('dragover'));
    this.el.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone().classList.remove('dragover');
      const file = e.dataTransfer?.files[0];
      if (file) void this.load(file);
    });
    // Stop the browser opening a file dropped outside the card.
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => e.preventDefault());
  }
}
