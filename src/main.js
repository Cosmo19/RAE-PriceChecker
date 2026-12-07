// App state and screen switching: Upload -> Results, and Back.

import 'bootstrap/dist/css/bootstrap.min.css';
import './style.css';

import { initUpload, getFiles, isReady } from './upload.js';
import { classify, STATUS_ORDER, HIDDEN_BY_DEFAULT, STATUS } from './classify.js';
import { DEFAULT_OPTIONS } from './flags.js';
import { buildRows, applyFlags, defaultOrder, summarise } from './viewmodel.js';
import { createTable, setRows, setThresholds } from './table.js';

const $ = (id) => document.getElementById(id);
const nf = (n) => n.toLocaleString('en-GB');

const app = {
  files: null,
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
initControls();

$('analyse').addEventListener('click', () => {
  if (!isReady()) return;
  app.files = getFiles();
  app.result = classify(app.files);
  app.rows = defaultOrder(applyFlags(buildRows(app.result), app.files, app.opts));
  app.statusFilter = null;
  app.severityFilter = null;
  showScreen('results');
  renderCards();
  $('results-meta').textContent = app.result.split ? '' : 'No Live-only export: Live and Discontinued are not split.';
  // Built on first use, once the container is visible so it can size itself.
  app.table ??= createTable($('results-table'));
  clearTableFilters();
  setRows(app.table, app.rows);
  applyFilters();
});

$('back').addEventListener('click', () => showScreen('upload'));

function showScreen(name) {
  $('screen-upload').classList.toggle('d-none', name !== 'upload');
  $('screen-results').classList.toggle('d-none', name !== 'results');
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

const STATUS_STYLE = {
  [STATUS.UPDATED]: 'warning',
  [STATUS.UNCHANGED]: 'secondary',
  [STATUS.NEW]: 'success',
  [STATUS.RELISTED_DISC]: 'info',
  [STATUS.RELISTED_ARCH]: 'info',
  [STATUS.BUNDLE]: 'primary',
  [STATUS.MISSING]: 'danger',
  [STATUS.CONFLICT]: 'danger',
  [STATUS.DISCONTINUED]: 'secondary',
  [STATUS.ARCHIVED]: 'secondary',
};

const card = ({ label, value, style, attrs = '', active = false, muted = false, isStatic = false }) =>
  `<div class="card sum-card border-${style} ${active ? 'active' : ''} ${muted ? 'muted' : ''} ${isStatic ? 'static' : ''}" ${attrs}>
     <div class="card-body py-1 px-2"><div class="lbl">${label}</div><div class="count">${value}</div></div>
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
