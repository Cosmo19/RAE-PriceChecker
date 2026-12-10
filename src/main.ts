// App: wires the components together. Upload screen -> fetch from the product
// API -> Results screen, and Back.

import { fetchBrandsProducts, fetchBySkus, unmatchedSkus, uniqueProducts, productsToSets, countStatuses, ApiError } from './lib/api';
import { classify, HIDDEN_BY_DEFAULT, STATUS, type Status } from './lib/classify';
import { DEFAULT_OPTIONS } from './lib/flags';
import { buildRows, applyFlags, defaultOrder, summarise } from './lib/viewmodel';
import type { ClassifyResult, Files, FlagOptions, Severity, ViewRow } from './lib/types';

import { byId, esc, nf } from './components/dom';
import { initTooltips } from './components/Tooltip';
import { UploadCard } from './components/UploadCard';
import { BrandPicker } from './components/BrandPicker';
import { LoadingOverlay } from './components/LoadingOverlay';
import { ResultsHeader, type FetchSummary } from './components/ResultsHeader';
import { SummaryCards } from './components/SummaryCards';
import { ThresholdControls } from './components/ThresholdControls';
import { ResultsTable } from './components/ResultsTable';

// After the components, so it loads after DataTables' CSS and wins where specificity ties.
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/600.css';
import '@fontsource/roboto/700.css';
import './style.css';

interface AppState {
  files: Files | null;
  fetched: FetchSummary | null;
  result: ClassifyResult | null;
  rows: ViewRow[]; // in default order (largest cost change first)
  opts: FlagOptions;
  statusFilter: Status | null;
  severityFilter: Severity | null;
  showHidden: boolean;
  showUnchanged: boolean;
}

const app: AppState = {
  files: null,
  fetched: null,
  result: null,
  rows: [],
  opts: { ...DEFAULT_OPTIONS },
  statusFilter: null,
  severityFilter: null,
  showHidden: false,
  showUnchanged: false,
};

// ---------- components ----------

initTooltips();

const analyseButton = byId<HTMLButtonElement>('analyse');
const updateAnalyse = () => (analyseButton.disabled = !(upload.isValid && brand.value.length));

const brand = new BrandPicker(byId('brand-picker'), updateAnalyse);
const upload = new UploadCard(byId('pricelist-upload'), {
  onChange: updateAnalyse,
  onFileLoaded: (name) => brand.suggestFrom(name),
});
const loading = new LoadingOverlay(byId('loading'));
const header = new ResultsHeader(byId('results-meta'), byId('results-warnings'));
const cards = new SummaryCards(byId('summary-cards'), {
  onStatus: (s) => {
    app.statusFilter = app.statusFilter === s ? null : s;
    applyFilters();
  },
  onSeverity: (s) => {
    app.severityFilter = app.severityFilter === s ? null : s;
    applyFilters();
  },
});
new ThresholdControls(byId('threshold-controls'), app.opts, {
  onOptions: (opts) => {
    app.opts = opts;
    ResultsTable.setThresholds(opts);
    refreshFlags();
  },
  onShowUnchanged: (on) => {
    app.showUnchanged = on;
    applyFilters();
  },
  onShowHidden: (on) => {
    app.showHidden = on;
    applyFilters();
  },
});
let table: ResultsTable | null = null; // built on first use, once its container is visible so it can size itself

analyseButton.addEventListener('click', () => void analyse());
byId('back').addEventListener('click', () => showScreen('upload'));
byId('clear-filters').addEventListener('click', () => {
  app.statusFilter = null;
  app.severityFilter = null;
  table?.clearFilters();
  applyFilters();
});

// ---------- analyse ----------

/** Fetch the chosen brands' products (and any price-list SKUs found under another brand), then compare. */
async function analyse(): Promise<void> {
  const P = upload.priceList;
  const chosen = brand.value;
  if (!P || !chosen.length) return;
  const names = chosen.length === 1 ? chosen[0]! : `${chosen.length} brands'`;
  const ctrl = new AbortController();
  byId('fetch-error').innerHTML = '';
  loading.show(`Fetching ${names} products from Brightpearl…`, ctrl);
  try {
    const { products, perBrand } = await fetchBrandsProducts(chosen, {
      signal: ctrl.signal,
      onProgress: (done, total) => total > 1 && loading.setDetail(`${nf(done)} of ${nf(total)} brands`),
    });
    loading.setDetail('');
    const missing = unmatchedSkus(P, products);
    let lookup: Awaited<ReturnType<typeof fetchBySkus>> = { products: [], skipped: 0 };
    if (missing.length) {
      loading.setText(`Looking up ${nf(missing.length)} price-list SKUs not found under ${chosen.length === 1 ? chosen[0] : 'the chosen brands'}…`);
      lookup = await fetchBySkus(missing, {
        signal: ctrl.signal,
        onProgress: (done, total) => total > 100 && loading.setDetail(`${nf(done)} of ${nf(total)}`),
      });
    }
    const sets = productsToSets(uniqueProducts([...products, ...lookup.products]));
    app.files = { P, LD: sets.LD, L: sets.L, A: sets.A, brands: chosen };
    app.fetched = {
      brands: chosen,
      brandProducts: products.length,
      perBrand,
      otherBrandSkus: new Set(lookup.products.map((p) => String(p.sku).toUpperCase())).size,
      statusCounts: countStatuses(products),
      unknownStatuses: sets.unknownStatuses,
      skipped: lookup.skipped,
    };
  } catch (err) {
    loading.hide();
    if ((err as Error).name === 'AbortError') return;
    console.error(err);
    const message = err instanceof ApiError ? err.message : `Something went wrong: ${(err as Error).message}`;
    byId('fetch-error').innerHTML = `<div class="alert alert-error">${esc(message)}</div>`;
    return;
  }
  loading.hide();
  showResults();
}

function showResults(): void {
  const files = app.files!;
  app.result = classify(files);
  app.rows = defaultOrder(applyFlags(buildRows(app.result), files, app.opts));
  app.statusFilter = null;
  app.severityFilter = null;
  showScreen('results');
  header.render(app.fetched!, files);
  table ??= new ResultsTable(byId('results-table'));
  table.clearFilters();
  table.setRows(app.rows);
  applyFilters();
}

function showScreen(name: 'upload' | 'results'): void {
  byId('screen-upload').classList.toggle('hidden', name !== 'upload');
  byId('screen-results').classList.toggle('hidden', name !== 'results');
}

// ---------- flags and filters ----------

function refreshFlags(): void {
  if (!table || !app.files) return;
  // Flags are updated on the row objects the table holds, keeping the user's sort and filters.
  applyFlags(app.rows, app.files, app.opts);
  table.invalidate();
  applyFilters();
}

function visibleByDefault(row: ViewRow): boolean {
  if (HIDDEN_BY_DEFAULT.has(row.status)) return app.showHidden;
  // Unchanged is collapsed, but an Unchanged row with a flag (e.g. a blank price) still shows.
  if (row.status === STATUS.UNCHANGED) return app.showUnchanged || row.severity != null;
  return true;
}

function rowFilter(row: ViewRow): boolean {
  if (app.statusFilter ? row.status !== app.statusFilter : !visibleByDefault(row)) return false;
  if (app.severityFilter && row.severity !== app.severityFilter) return false;
  return true;
}

function applyFilters(): void {
  if (!table || !app.result) return;
  table.setFilter(rowFilter);
  cards.render({
    counts: app.result.counts,
    ...summarise(app.rows),
    statusFilter: app.statusFilter,
    severityFilter: app.severityFilter,
    showHidden: app.showHidden,
    showUnchanged: app.showUnchanged,
  });
}
