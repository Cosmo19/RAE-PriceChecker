// Upload screen: one price-list card (drag and drop, column mapping dropdowns)
// and the brand picker. Brightpearl data comes from the product API (api.js).

import { FIELD_LABELS, COLUMN_MAP } from './config.js';
import BRANDS from './brands.json';
import { parseFile } from './parse.js';
import { mapColumns, normaliseRows } from './normalise.js';

const KIND = 'priceList';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (n == null ? '–' : n.toLocaleString('en-GB'));
const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The brand a filename names, or null. Longest match wins ("Black Diamond" over "Black"). */
export function suggestBrand(filename, brands = BRANDS) {
  const name = squash(filename);
  let best = null;
  for (const b of brands) {
    const k = squash(b);
    if (k.length >= 3 && name.includes(k) && (!best || k.length > squash(best).length)) best = b;
  }
  return best;
}

let st = emptyState();
let brandChosenByUser = false;
let onChange = () => {};

function emptyState() {
  return { file: null, loading: false, error: null, parsed: null, overrides: {}, map: null, norm: null };
}

export function initUpload({ onStateChange }) {
  onChange = onStateChange;
  const card = document.getElementById('pricelist-card');
  wireDrop(card, (files) => loadFile(files[0]));
  // Stop the browser opening a file dropped outside the card.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  const select = document.getElementById('brand');
  select.innerHTML = `<option value="">Choose a brand…</option>${BRANDS.map((b) => `<option>${esc(b)}</option>`).join('')}`;
  select.addEventListener('change', () => {
    brandChosenByUser = true;
    brandHint(select.value ? '' : null);
    update();
  });
  render();
  update();
}

/** Normalised price list, or null. */
export function getPriceList() {
  return isValid() ? st.norm : null;
}

export function getBrand() {
  return document.getElementById('brand').value || null;
}

export function getFileInfo() {
  return st.file;
}

export function isReady() {
  return isValid() && Boolean(getBrand());
}

function isValid() {
  return Boolean(st.norm && !st.error && st.map && st.map.missingRequired.length === 0);
}

function update() {
  document.getElementById('analyse').disabled = !isReady();
  onChange();
}

function brandHint(text) {
  const el = document.getElementById('brand-hint');
  el.textContent = text ?? 'The price list has no brand column, so choose the brand to compare against.';
}

async function loadFile(file) {
  st = { ...emptyState(), file: { name: file.name, size: file.size, lastModified: file.lastModified }, loading: true };
  render();
  try {
    st.parsed = parseFile(await file.arrayBuffer());
    remap();
  } catch (err) {
    console.error(err);
    st.error = err.message || String(err);
  }
  st.loading = false;
  // Pre-select the brand the filename names, unless the user already picked one.
  const brand = suggestBrand(file.name);
  if (brand && !brandChosenByUser) {
    document.getElementById('brand').value = brand;
    brandHint(`Picked from the filename. Change it if it is wrong.`);
  }
  render();
  update();
}

function remap() {
  st.map = mapColumns(st.parsed.headers, KIND, st.overrides);
  st.norm = st.map.missingRequired.length ? null : normaliseRows(st.parsed, st.map.mapping);
}

function clear() {
  st = emptyState();
  render();
  update();
}

// ---------- rendering ----------

function render() {
  const el = document.getElementById('pricelist-card');
  let body;
  if (!st.file) {
    body = `
      <div class="drop-zone flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 p-10 text-center text-slate-500 hover:border-slate-400">
        <div>Drop the incoming price list here or <span class="text-rae underline">browse</span></div>
        <div class="mt-1 text-xs">.xls, .xlsx or .csv</div>
      </div>`;
  } else if (st.loading) {
    body = `<div class="py-8 text-center"><div class="spinner"></div><div class="mt-2 text-sm">Reading ${esc(st.file.name)}…</div></div>`;
  } else {
    body = loadedBody();
  }

  el.innerHTML = `
    <div class="flex items-center gap-2 border-b border-slate-200 px-4 py-2">
      <span class="font-semibold">Incoming price list</span>
      <span class="ml-auto rounded bg-rae px-1.5 py-0.5 text-xs font-medium text-white">Required</span>
    </div>
    <div class="p-4">${body}</div>
    <input type="file" class="hidden" accept=".xls,.xlsx,.csv" />`;

  const input = el.querySelector('input[type=file]');
  input.addEventListener('change', () => input.files[0] && loadFile(input.files[0]));
  el.querySelector('.drop-zone')?.addEventListener('click', () => input.click());
  el.querySelector('[data-action=replace]')?.addEventListener('click', () => input.click());
  el.querySelector('[data-action=clear]')?.addEventListener('click', clear);
  el.querySelectorAll('select[data-field]').forEach((sel) =>
    sel.addEventListener('change', () => {
      st.overrides[sel.dataset.field] = sel.value || null;
      remap();
      render();
      update();
    }),
  );
  el.querySelectorAll('[data-unmap]').forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      delete st.overrides[a.dataset.unmap];
      remap();
      render();
      update();
    }),
  );
}

function loadedBody() {
  const actions = `
    <div class="mt-4 flex gap-2">
      <button class="btn btn-outline" data-action="replace">Replace</button>
      <button class="btn btn-danger" data-action="clear">Remove</button>
    </div>`;
  const name = `<div class="mb-2 font-semibold break-all">${esc(st.file.name)}</div>`;
  if (st.error) return `${name}<div class="alert alert-error">${esc(st.error)}</div>${actions}`;

  const p = st.parsed;
  const n = st.norm;
  const dupRows = n ? n.duplicates.reduce((t, d) => t + d.dup.count - 1, 0) : null;
  const dupDiffer = n ? n.duplicates.filter((d) => d.dup.pricesDiffer).length : 0;
  const stat = (label, value) => `<dt class="text-slate-500">${label}</dt><dd>${value}</dd>`;
  const stats = `
    <dl class="mb-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
      ${stat('Sheet used', `${esc(p.sheetName)}${p.sheetNames.length > 1 ? ` <span class="text-slate-500">(of ${p.sheetNames.length})</span>` : ''}`)}
      ${stat('Header row', p.headerRow)}
      ${stat('Rows', fmt(p.rows.length))}
      ${stat('Unique SKUs', n ? fmt(n.records.size) : '–')}
      ${stat('Blank SKUs (excluded)', n ? fmt(n.blankSkus) : '–')}
      ${stat('Duplicate SKUs', n ? `${fmt(n.duplicates.length)}${n.duplicates.length ? ` <span class="text-slate-500">(${fmt(dupRows)} extra rows)</span>` : ''}${dupDiffer ? `<div class="text-red-700">${dupDiffer} with differing prices</div>` : ''}` : '–')}
    </dl>`;

  const missing = st.map.unmapped;
  const mapping = missing.length
    ? `<div class="mb-1 text-sm font-semibold">Unmapped columns</div>
       ${missing
         .map((f) => {
           const required = st.map.missingRequired.includes(f);
           const opts = p.headers.map((h) => `<option value="${esc(h)}">${esc(h)}</option>`).join('');
           return `<div class="mb-1 flex items-center gap-2">
             <label class="grow text-sm ${required ? 'font-semibold text-red-700' : ''}">
               ${esc(FIELD_LABELS[f])} <span class="text-slate-500">(“${esc(COLUMN_MAP[KIND][f])}”)</span>${required ? ' *' : ''}
             </label>
             <select class="field w-64 py-1" data-field="${f}"><option value="">— not in file —</option>${opts}</select>
           </div>`;
         })
         .join('')}`
    : '<div class="text-sm text-green-700">All columns mapped.</div>';

  const remapped = Object.entries(st.overrides)
    .filter(([, h]) => h)
    .map(([f, h]) => `<div class="text-xs text-slate-500">${esc(FIELD_LABELS[f])} ← “${esc(h)}” <a href="#" class="underline" data-unmap="${f}">undo</a></div>`)
    .join('');

  return `${name}${stats}${mapping}${remapped}${actions}`;
}

// ---------- drag and drop ----------

function wireDrop(el, onFiles) {
  const zone = () => el.querySelector('.drop-zone') ?? el;
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone().classList.add('dragover');
  });
  el.addEventListener('dragleave', () => zone().classList.remove('dragover'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone().classList.remove('dragover');
    if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]);
  });
}
