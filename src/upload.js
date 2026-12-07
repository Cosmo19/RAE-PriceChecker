// Upload screen: four slot cards, drag-and-drop, column mapping dropdowns,
// set summary and cross-file warnings.

import { SLOTS, FIELD_LABELS, COLUMN_MAP, FILENAME_HINTS } from './config.js';
import { parseFile } from './parse.js';
import { mapColumns, normaliseRows } from './normalise.js';
import { setSummary } from './classify.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (n == null ? '–' : n.toLocaleString('en-GB'));

/** Slot a filename suggests, or null. */
export function suggestSlot(filename) {
  const n = filename.toLowerCase();
  return FILENAME_HINTS.find((h) => h.test(n))?.slot ?? null;
}

/** slot id -> state */
const state = Object.fromEntries(SLOTS.map((s) => [s.id, emptySlot()]));
let onChange = () => {};

function emptySlot() {
  return { file: null, loading: false, error: null, parsed: null, overrides: {}, map: null, norm: null };
}

export function initUpload({ onStateChange }) {
  onChange = onStateChange;
  renderCards();
  wireDropAll();
  renderSummary();
}

/** Normalised files keyed by set name (P, LD, L, A); null for empty or invalid slots. */
export function getFiles() {
  const out = {};
  for (const s of SLOTS) out[s.key] = isValid(state[s.id]) ? state[s.id].norm : null;
  return out;
}

/** File identities, for keying review state later. */
export function getFileInfo() {
  return SLOTS.map((s) => state[s.id].file);
}

export function isReady() {
  return SLOTS.filter((s) => s.required).every((s) => isValid(state[s.id]));
}

function isValid(st) {
  return Boolean(st.norm && !st.error && st.map && st.map.missingRequired.length === 0);
}

async function loadFile(slotId, file) {
  const slot = SLOTS.find((s) => s.id === slotId);
  state[slotId] = { ...emptySlot(), file: { name: file.name, size: file.size, lastModified: file.lastModified }, loading: true };
  renderCard(slot);
  try {
    const buf = await file.arrayBuffer();
    const parsed = parseFile(buf);
    state[slotId].parsed = parsed;
    remap(slot);
  } catch (err) {
    console.error(err);
    state[slotId].error = err.message || String(err);
  }
  state[slotId].loading = false;
  renderCard(slot);
  renderSummary();
}

function remap(slot) {
  const st = state[slot.id];
  st.map = mapColumns(st.parsed.headers, slot.kind, st.overrides);
  st.norm = st.map.missingRequired.length ? null : normaliseRows(st.parsed, st.map.mapping);
}

function clearSlot(slotId) {
  state[slotId] = emptySlot();
  renderCard(SLOTS.find((s) => s.id === slotId));
  renderSummary();
}

// ---------- rendering ----------

function renderCards() {
  const wrap = document.getElementById('slot-cards');
  wrap.innerHTML = SLOTS.map(
    (s) => `<div class="col-12 col-md-6 col-xxl-3"><div class="card h-100 slot-card" id="slot-${s.id}"></div></div>`,
  ).join('');
  SLOTS.forEach((s) => {
    renderCard(s);
    // Wired once: the card element persists while its contents re-render.
    wireDrop(document.getElementById(`slot-${s.id}`), (files) => loadFile(s.id, files[0]));
  });
}

function renderCard(slot) {
  const el = document.getElementById(`slot-${slot.id}`);
  const st = state[slot.id];
  const badge = slot.required
    ? '<span class="badge text-bg-primary">Required</span>'
    : '<span class="badge text-bg-secondary">Recommended</span>';

  let body;
  if (!st.file) {
    body = `
      <div class="drop-zone border border-2 border-dashed rounded-3 p-4 text-center text-body-secondary h-100 d-flex flex-column justify-content-center">
        <div>Drop a file here or <span class="link-primary text-decoration-underline">browse</span></div>
        <div class="small mt-1">.xls, .xlsx or .csv</div>
      </div>`;
  } else if (st.loading) {
    body = `<div class="text-center py-4"><div class="spinner-border" role="status"></div><div class="mt-2">Reading ${esc(st.file.name)}…</div></div>`;
  } else {
    body = loadedBody(slot, st);
  }

  el.innerHTML = `
    <div class="card-header d-flex align-items-center gap-2">
      <span class="fw-semibold">${slot.id}. ${esc(slot.label)}</span>
      <span class="ms-auto">${badge}</span>
    </div>
    <div class="card-body">${body}</div>
    <input type="file" class="d-none" accept=".xls,.xlsx,.csv" />`;

  const input = el.querySelector('input[type=file]');
  input.addEventListener('change', () => input.files[0] && loadFile(slot.id, input.files[0]));
  el.querySelector('.drop-zone')?.addEventListener('click', () => input.click());
  el.querySelector('[data-action=replace]')?.addEventListener('click', () => input.click());
  el.querySelector('[data-action=clear]')?.addEventListener('click', () => clearSlot(slot.id));
  el.querySelectorAll('select[data-field]').forEach((sel) =>
    sel.addEventListener('change', () => {
      st.overrides[sel.dataset.field] = sel.value || null;
      remap(slot);
      renderCard(slot);
      renderSummary();
    }),
  );
}

function loadedBody(slot, st) {
  const actions = `
    <div class="d-flex gap-2 mt-3">
      <button class="btn btn-sm btn-outline-secondary" data-action="replace">Replace</button>
      <button class="btn btn-sm btn-outline-danger" data-action="clear">Remove</button>
    </div>`;
  const name = `<div class="fw-semibold text-break mb-2">${esc(st.file.name)}</div>`;
  if (st.error) return `${name}<div class="alert alert-danger py-2 mb-0">${esc(st.error)}</div>${actions}`;

  const suggested = suggestSlot(st.file.name);
  const hint =
    suggested && suggested !== slot.id
      ? `<div class="alert alert-warning py-1 px-2 small">The filename suggests slot ${suggested} (${esc(SLOTS[suggested - 1].label)}).</div>`
      : '';

  const p = st.parsed;
  const n = st.norm;
  const dupRows = n ? n.duplicates.reduce((t, d) => t + d.dup.count - 1, 0) : null;
  const dupDiffer = n ? n.duplicates.filter((d) => d.dup.pricesDiffer).length : 0;
  const stats = `
    <dl class="row mb-2 small">
      <dt class="col-6 fw-normal text-body-secondary">Sheet used</dt><dd class="col-6 mb-1">${esc(p.sheetName)}${p.sheetNames.length > 1 ? ` <span class="text-body-secondary">(of ${p.sheetNames.length})</span>` : ''}</dd>
      <dt class="col-6 fw-normal text-body-secondary">Header row</dt><dd class="col-6 mb-1">${p.headerRow}</dd>
      <dt class="col-6 fw-normal text-body-secondary">Rows</dt><dd class="col-6 mb-1">${fmt(p.rows.length)}</dd>
      <dt class="col-6 fw-normal text-body-secondary">Unique SKUs</dt><dd class="col-6 mb-1">${n ? fmt(n.records.size) : '–'}</dd>
      <dt class="col-6 fw-normal text-body-secondary">Blank SKUs (excluded)</dt><dd class="col-6 mb-1">${n ? fmt(n.blankSkus) : '–'}</dd>
      <dt class="col-6 fw-normal text-body-secondary">Duplicate SKUs</dt>
      <dd class="col-6 mb-1">${n ? `${fmt(n.duplicates.length)}${n.duplicates.length ? ` <span class="text-body-secondary">(${fmt(dupRows)} extra rows)</span>` : ''}` : '–'}
        ${dupDiffer ? `<div class="text-danger">${dupDiffer} with differing prices</div>` : ''}</dd>
    </dl>`;

  const missing = st.map.unmapped;
  const mapping = missing.length
    ? `<div class="small fw-semibold mb-1">Unmapped columns</div>
       ${missing
         .map((f) => {
           const required = st.map.missingRequired.includes(f);
           const opts = p.headers.map((h) => `<option value="${esc(h)}">${esc(h)}</option>`).join('');
           return `<div class="mapping-row d-flex align-items-center gap-2 mb-1">
             <label class="small flex-grow-1 ${required ? 'text-danger fw-semibold' : ''}">
               ${esc(FIELD_LABELS[f])} <span class="text-body-secondary">(“${esc(COLUMN_MAP[slot.kind][f])}”)</span>${required ? ' *' : ''}
             </label>
             <select class="form-select form-select-sm" data-field="${f}"><option value="">— not in file —</option>${opts}</select>
           </div>`;
         })
         .join('')}`
    : '<div class="small text-success">All columns mapped.</div>';

  const remapped = Object.entries(st.overrides)
    .filter(([, h]) => h)
    .map(([f, h]) => `<div class="small text-body-secondary">${esc(FIELD_LABELS[f])} ← “${esc(h)}” <a href="#" data-unmap="${f}">undo</a></div>`)
    .join('');

  return `${name}${hint}${stats}${mapping}${remapped}${actions}`;
}

function renderSummary() {
  const el = document.getElementById('set-summary');
  const files = getFiles();
  const anyLoaded = Object.values(files).some(Boolean);
  document.getElementById('analyse').disabled = !isReady();
  if (!anyLoaded) {
    el.innerHTML = '';
    return;
  }
  const { counts, warnings } = setSummary(files);
  const tiles = [
    ['Price list', counts.priceList],
    ...(counts.liveOrDiscontinued != null
      ? [['Live/Discontinued', counts.liveOrDiscontinued]]
      : [['Live', counts.live], ['Discontinued', counts.discontinued]]),
    ['Archived', counts.archived],
  ];
  el.innerHTML = `
    <h2 class="h6 text-body-secondary text-uppercase">Set summary (unique SKUs)</h2>
    <div class="d-flex flex-wrap gap-2 mb-3">
      ${tiles
        .map(
          ([label, v]) => `<div class="border rounded-3 bg-body px-3 py-2"><div class="small text-body-secondary">${label}</div><div class="fs-5 fw-semibold">${fmt(v)}</div></div>`,
        )
        .join('')}
    </div>
    ${warnings
      .map(
        (w) => `<div class="alert ${w.level === 'warn' ? 'alert-warning' : 'alert-info'} py-2 mb-2">${esc(w.text)}
          ${w.examples ? `<div class="small mt-1">e.g. ${w.examples.map((s) => `<code>${esc(s)}</code>`).join(', ')}</div>` : ''}</div>`,
      )
      .join('')}`;
  onChange();
}

// ---------- drag and drop ----------

function wireDrop(el, onFiles) {
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.add('dragover');
  });
  el.addEventListener('dragleave', () => el.classList.remove('dragover'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('dragover');
    if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]);
  });
}

function wireDropAll() {
  const el = document.getElementById('drop-all');
  wireDrop(el, (files) => {
    const unplaced = [];
    for (const f of files) {
      const slot = suggestSlot(f.name);
      if (slot) loadFile(slot, f);
      else unplaced.push(f.name);
    }
    el.textContent = unplaced.length
      ? `Could not place from filename: ${unplaced.join(', ')}. Drop these on a card.`
      : 'Drop all files here to auto-assign by filename, or use each card below.';
  });
  // Stop the browser opening a file dropped outside the targets.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
}

// "undo" links on manual mappings
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-unmap]');
  if (!a) return;
  e.preventDefault();
  const card = a.closest('.slot-card');
  const id = Number(card.id.replace('slot-', ''));
  const slot = SLOTS.find((s) => s.id === id);
  delete state[id].overrides[a.dataset.unmap];
  remap(slot);
  renderCard(slot);
  renderSummary();
});
