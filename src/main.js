// App state and screen switching: Upload -> Results, and Back.

import './style.css';

import { initUpload, getPriceList, getBrand, isReady } from './upload.js';
import { fetchBrandProducts, fetchBySkus, unmatchedSkus, uniqueProducts, productsToSets, countStatuses, ApiError } from './api.js';
import { initTooltips } from './tooltip.js';
import { classify, setSummary, STATUS_ORDER, HIDDEN_BY_DEFAULT, STATUS } from './classify.js';
import { DEFAULT_OPTIONS } from './flags.js';
import { buildRows, applyFlags, defaultOrder, summarise } from './viewmodel.js';
import { createTable, setRows, setThresholds, STATUS_STYLE } from './table.js';

const $ = (id) => document.getElementById(id);
const nf = (n) => n.toLocaleString('en-GB');
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const app = {
  files: null, // { P, LD, L, A, brand }
  meta: null, // what the product API returned, for the results header
  result: null,
  rows: [], // view rows, in default order (largest cost change first)
  table: null, // DataTables API
  opts: { ...DEFAULT_OPTIONS },
  statusFilter: null, // one status, or null
  severityFilter: null, // 'error' | 'warn' | null
  showHidden: false,
  showUnchanged: false,
};

initUpload({ onStateChange: () => {} });
initTooltips();
initControls();

$('analyse').addEventListener('click', analyse);

/** Fetch the brand's products (and any price-list SKUs found under another brand), then compare. */
async function analyse() {
  if (!isReady()) return;
  const P = getPriceList();
  const brand = getBrand();
  const ctrl = new AbortController();
  $('fetch-error').innerHTML = '';
  showLoading(`Fetching ${brand} products from Brightpearl…`, ctrl);
  try {
    const products = await fetchBrandProducts(brand, { signal: ctrl.signal });
    const missing = unmatchedSkus(P, products);
    let lookup = { products: [], skipped: 0 };
    if (missing.length) {
      setLoading(`Looking up ${nf(missing.length)} price-list SKUs not found under ${brand}…`);
      lookup = await fetchBySkus(missing, {
        signal: ctrl.signal,
        onProgress: (done, total) => total > 100 && setLoadingSub(`${nf(done)} of ${nf(total)}`),
      });
    }
    const sets = productsToSets(uniqueProducts([...products, ...lookup.products]));
    app.files = { P, LD: sets.LD, L: sets.L, A: sets.A, brand };
    app.meta = {
      brand,
      brandProducts: products.length,
      otherBrandSkus: new Set(lookup.products.map((p) => String(p.sku).toUpperCase())).size,
      statusCounts: countStatuses(products),
      unknownStatuses: sets.unknownStatuses,
      skipped: lookup.skipped,
    };
  } catch (err) {
    hideLoading();
    if (err.name === 'AbortError') return;
    console.error(err);
    $('fetch-error').innerHTML = `<div class="alert alert-error">${esc(err instanceof ApiError ? err.message : `Something went wrong: ${err.message}`)}</div>`;
    return;
  }
  hideLoading();
  showResults();
}

function showResults() {
  app.result = classify(app.files);
  app.rows = defaultOrder(applyFlags(buildRows(app.result), app.files, app.opts));
  app.statusFilter = null;
  app.severityFilter = null;
  showScreen('results');
  renderMeta();
  renderCards();
  // Built on first use, once the container is visible so it can size itself.
  app.table ??= createTable($('results-table'));
  clearTableFilters();
  setRows(app.table, app.rows);
  applyFilters();
}

// ---------- loading overlay ----------

let loadingTimer = null;

function showLoading(text, ctrl) {
  const started = Date.now();
  setLoading(text);
  $('loading').classList.replace('hidden', 'flex');
  $('loading-cancel').onclick = () => ctrl.abort();
  clearInterval(loadingTimer);
  loadingTimer = setInterval(() => {
    const s = Math.round((Date.now() - started) / 1000);
    if (s >= 3) setLoadingSub(`${s}s`);
  }, 1000);
}

function setLoading(text) {
  $('loading-text').textContent = text;
  setLoadingSub('');
}

function setLoadingSub(text) {
  $('loading-sub').textContent = text;
}

function hideLoading() {
  clearInterval(loadingTimer);
  $('loading').classList.replace('flex', 'hidden');
}

// ---------- results header ----------

function renderMeta() {
  const m = app.meta;
  const order = ['LIVE', 'DISCONTINUED', 'ARCHIVED', ...m.unknownStatuses];
  const byStatus = order
    .filter((k) => m.statusCounts[k])
    .map((k) => `${k.charAt(0)}${k.slice(1).toLowerCase()} ${nf(m.statusCounts[k])}`)
    .join(', ');
  $('results-meta').textContent = `${m.brand}: ${nf(m.brandProducts)} Brightpearl products${byStatus ? ` (${byStatus})` : ''}`;

  const warnings = [];
  if (!m.brandProducts) {
    warnings.push(['warn', `Brightpearl returned no products for the brand "${m.brand}". Check the brand is right: every price-list SKU not found elsewhere shows as New.`]);
  }
  if (m.otherBrandSkus) {
    warnings.push(['info', `${nf(m.otherBrandSkus)} price-list SKU(s) were found in Brightpearl under another brand. They are compared as normal and flagged "Brand".`]);
  }
  if (m.unknownStatuses.length) {
    warnings.push(['warn', `Unrecognised Brightpearl status: ${m.unknownStatuses.join(', ')}. Those products are treated as Discontinued.`]);
  }
  if (m.skipped) {
    warnings.push(['warn', `${nf(m.skipped)} price-list SKU(s) contain "," or "%" and could not be looked up under other brands.`]);
  }
  for (const w of setSummary(app.files).warnings.filter((w) => w.level === 'warn' && !/Brand varies/.test(w.text))) {
    warnings.push(['warn', w.text]);
  }
  $('results-warnings').innerHTML = warnings
    .map(([level, text]) => `<div class="alert ${level === 'warn' ? 'alert-warn' : 'alert-info'}">${esc(text)}</div>`)
    .join('');
}

$('back').addEventListener('click', () => showScreen('upload'));

function showScreen(name) {
  $('screen-upload').classList.toggle('hidden', name !== 'upload');
  $('screen-results').classList.toggle('hidden', name !== 'results');
}

// ---------- controls ----------

function initControls() {
  const amber = $('amber'), red = $('red');
  amber.value = app.opts.amber;
  red.value = app.opts.red;
  showThresholds();

  // Re-flag live while dragging, at most once per frame.
  let pending = false;
  const reflag = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      refreshFlags();
    });
  };
  amber.addEventListener('input', () => {
    app.opts.amber = Number(amber.value);
    if (app.opts.amber > app.opts.red) red.value = app.opts.red = app.opts.amber;
    showThresholds();
    reflag();
  });
  red.addEventListener('input', () => {
    app.opts.red = Number(red.value);
    if (app.opts.red < app.opts.amber) amber.value = app.opts.amber = app.opts.red;
    showThresholds();
    reflag();
  });
  $('below-cost').addEventListener('change', (e) => {
    app.opts.sellsBelowCost = e.target.checked;
    refreshFlags();
  });
  $('show-hidden').addEventListener('change', (e) => {
    app.showHidden = e.target.checked;
    applyFilters();
  });
  $('show-unchanged').addEventListener('change', (e) => {
    app.showUnchanged = e.target.checked;
    applyFilters();
  });
  $('clear-filters').addEventListener('click', () => {
    app.statusFilter = null;
    app.severityFilter = null;
    clearTableFilters();
    applyFilters();
  });
}

/** Clear DataTables' own search, column filters and sorting (back to largest change first). */
function clearTableFilters() {
  if (!app.table) return;
  app.table.search('');
  app.table.columns().columnControl.searchClear();
  app.table.order([]);
}

function showThresholds() {
  $('amber-val').textContent = app.opts.amber;
  $('red-val').textContent = app.opts.red;
  setThresholds(app.opts);
}

function refreshFlags() {
  if (!app.table) return;
  // Flags are updated on the row objects the table holds; invalidate so DataTables
  // re-reads them for sorting, filtering and display, keeping the user's sort and filters.
  applyFlags(app.rows, app.files, app.opts);
  app.table.rows().invalidate('data');
  applyFilters();
}

// ---------- filtering ----------

function visibleByDefault(row) {
  if (HIDDEN_BY_DEFAULT.has(row.status)) return app.showHidden;
  // Unchanged is collapsed, but an Unchanged row with a flag (e.g. a blank price) still shows.
  if (row.status === STATUS.UNCHANGED) return app.showUnchanged || row.severity != null;
  return true;
}

function rowFilter(row) {
  if (app.statusFilter ? row.status !== app.statusFilter : !visibleByDefault(row)) return false;
  if (app.severityFilter && row.severity !== app.severityFilter) return false;
  return true;
}

function applyFilters() {
  if (!app.table) return;
  // The summary cards and switches filter through a named fixed search, alongside
  // DataTables' own global search and ColumnControl's column filters.
  app.table.search.fixed('app', (_data, row) => rowFilter(row)).draw(false);
  renderCards();
}

// ---------- summary cards ----------


const card = ({ label, value, style, attrs = '', active = false, muted = false, isStatic = false }) =>
  `<div class="sum-card accent-${style} ${active ? 'active' : ''} ${muted ? 'muted' : ''} ${isStatic ? 'static' : ''}" ${attrs}>
     <div class="lbl">${label}</div><div class="count">${value}</div>
   </div>`;

function renderCards() {
  const { counts } = app.result;
  const { errors, warns, medianGbpPct } = summarise(app.rows);
  const med = medianGbpPct == null ? '–' : `${medianGbpPct > 0 ? '+' : ''}${medianGbpPct.toFixed(1)}%`;

  $('headline-cards').innerHTML = [
    card({ label: 'Rows with errors', value: nf(errors), style: 'danger', attrs: 'data-severity="error" title="Click to filter"', active: app.severityFilter === 'error' }),
    card({ label: 'Rows with warnings', value: nf(warns), style: 'warning', attrs: 'data-severity="warn" title="Click to filter"', active: app.severityFilter === 'warn' }),
    card({ label: 'Median cost Δ%', value: med, style: 'secondary', isStatic: true, attrs: 'title="Across all SKUs with a current and new cost"' }),
  ].join('');

  $('status-cards').innerHTML = STATUS_ORDER.filter((s) => counts[s] > 0 || !HIDDEN_BY_DEFAULT.has(s))
    .map((s) =>
      card({
        label: s,
        value: nf(counts[s]),
        style: STATUS_STYLE[s],
        attrs: `data-status="${s}" title="Click to filter"`,
        active: app.statusFilter === s,
        muted: app.statusFilter == null && (HIDDEN_BY_DEFAULT.has(s) ? !app.showHidden : s === STATUS.UNCHANGED && !app.showUnchanged),
      }),
    )
    .join('');
}

// One delegated listener for both card rows.
document.addEventListener('click', (e) => {
  const c = e.target.closest('.sum-card');
  if (!c || c.classList.contains('static')) return;
  if (c.dataset.status) app.statusFilter = app.statusFilter === c.dataset.status ? null : c.dataset.status;
  if (c.dataset.severity) app.severityFilter = app.severityFilter === c.dataset.severity ? null : c.dataset.severity;
  applyFilters();
});
