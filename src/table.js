// Results table (DataTables). Cost changes come first: SKU, Status, Flags,
// then one group per price (Δ%, £ Δ, Now, New), then product details.
// Sorting and per-column filtering use DataTables' ColumnControl extension;
// Scroller renders only the visible rows; Buttons hides or collapses groups.

import DataTable from 'datatables.net-bs5';
import 'datatables.net-columncontrol-bs5';
import 'datatables.net-scroller-bs5';
import 'datatables.net-fixedcolumns-bs5';
import 'datatables.net-buttons-bs5';
import 'datatables.net-buttons/js/buttons.colVis.mjs';

import 'datatables.net-bs5/css/dataTables.bootstrap5.min.css';
import 'datatables.net-columncontrol-bs5/css/columnControl.bootstrap5.min.css';
import 'datatables.net-scroller-bs5/css/scroller.bootstrap5.min.css';
import 'datatables.net-fixedcolumns-bs5/css/fixedColumns.bootstrap5.min.css';
import 'datatables.net-buttons-bs5/css/buttons.bootstrap5.min.css';

import { PRICE_FIELDS, FIELD_LABELS } from './config.js';
import { FLAG, DEFAULT_OPTIONS } from './flags.js';
import { STATUS, STATUS_ORDER } from './classify.js';

/** Thresholds used to colour Δ% cells; updated by setThresholds. */
let thresholds = { ...DEFAULT_OPTIONS };
export function setThresholds(opts) {
  thresholds = { ...opts };
}

const SHORT = {
  [FLAG.LARGE]: 'Large',
  [FLAG.NOTABLE]: 'Notable',
  [FLAG.DECREASE]: 'Decrease',
  [FLAG.DECIMAL]: 'Decimal slip',
  [FLAG.MISSING_NEW]: 'No new price',
  [FLAG.MISSING_CURRENT]: 'No current price',
  [FLAG.DUPLICATE]: 'Duplicate',
  [FLAG.BRAND]: 'Brand',
  [FLAG.BELOW_COST]: 'Below cost',
};

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- cell renderers (display HTML; raw values for sort, filter and type) ----------

const num = (fmt) => (v, type, row) => (type === 'display' ? (v == null ? '' : fmt(v, row)) : v ?? '');

const money = num((v) => v.toFixed(2));
const signedMoney = num((v) => (v === 0 ? '0.00' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`));
const newMoney = (f) => num((v, row) => (row.changedFields.includes(f) ? `<b>${v.toFixed(2)}</b>` : v.toFixed(2)));

const pct = num((v) => {
  const a = Math.abs(v);
  const band = a >= thresholds.red ? ' pct-red' : a >= thresholds.amber ? ' pct-amber' : '';
  const dir = v > 0 ? ' pct-up' : v < 0 ? ' pct-down' : '';
  const text = v === 0 ? '0.0%' : `${v > 0 ? '▲ +' : '▼ −'}${a.toFixed(1)}%`;
  return `<span class="pct${band}${dir}">${text}</span>`;
});

/** Bootstrap colour per status, shared with the summary cards. */
export const STATUS_STYLE = {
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

/**
 * Status column: the status label first, then one label per flag.
 * Filters on the text of both; sorts errors first, then warnings, then by status order.
 */
function statusRender(_v, type, row) {
  if (type === 'display') {
    const status = `<span class="tag tag-status tag-${STATUS_STYLE[row.status]}">${esc(row.status)}</span>`;
    const flags = row.flags.map(
      (f) => `<span class="tag tag-flag-${f.severity}" title="${esc(`${f.flag}: ${f.detail}`)}">${SHORT[f.flag]}</span>`,
    );
    return [status, ...flags].join('');
  }
  if (type === 'sort' || type === 'type') {
    return `${2 - row.severityRank}${String(STATUS_ORDER.indexOf(row.status)).padStart(2, '0')}`;
  }
  // Searchable by the short label shown and by the full flag name.
  return `${row.status} ${row.flags.map((f) => `${SHORT[f.flag]} ${f.flag}`).join(' ')}`;
}

// ---------- columns ----------

// Controls go on the column-title row (header row 1), not the group row above it.
const cc = (search) => ({ target: 1, content: ['order', ['orderAsc', 'orderDesc', 'orderClear', 'spacer', search, 'searchClear']] });
const ccText = cc('searchText');
const ccNumber = cc('searchNumber');
const ccList = cc('searchList');

/** Column definitions, with the group each belongs to (for collapse / hide). */
function columnDefs() {
  const cols = [
    { data: 'sku', title: 'SKU', render: DataTable.render.text(), columnControl: ccText, group: 'id', className: 'col-sku' },
    { data: 'itemName', title: 'Product name', render: DataTable.render.text(), columnControl: ccText, group: 'id', className: 'col-name' },
    { data: 'status', title: 'Status', render: statusRender, type: 'string', columnControl: ccText, group: 'id', className: 'col-status' },
  ];
  for (const f of PRICE_FIELDS) {
    const L = FIELD_LABELS[f];
    cols.push(
      { data: `${f}_pct`, title: `${L}: Δ%`, render: pct, type: 'num', className: 'dt-right', columnControl: ccNumber, group: f, role: 'key' },
      { data: `${f}_diff`, title: `${L}: £ Δ`, render: signedMoney, type: 'num', className: 'dt-right', columnControl: ccNumber, group: f, role: 'detail' },
      { data: `${f}_cur`, title: `${L}: Now`, render: money, type: 'num', className: 'dt-right', columnControl: ccNumber, group: f, role: 'detail' },
      { data: `${f}_new`, title: `${L}: New`, render: newMoney(f), type: 'num', className: 'dt-right', columnControl: ccNumber, group: f, role: 'detail' },
    );
  }
  cols.push(
    { data: 'productType', title: 'Product type', render: DataTable.render.text(), columnControl: ccText, group: 'details', role: 'key' },
    { data: 'onHand', title: 'On hand', render: num((v) => String(v)), type: 'num', className: 'dt-right', columnControl: ccNumber, group: 'details', role: 'detail' },
    { data: 'bpState', title: 'Brightpearl', render: DataTable.render.text(), columnControl: ccList, group: 'details', role: 'detail' },
  );
  return cols;
}

const GROUPS = [...PRICE_FIELDS.map((f) => ({ key: f, title: FIELD_LABELS[f] })), { key: 'details', title: 'Details' }];

/** Two header rows: group titles (clickable to collapse), then column titles. */
function buildTable(container, cols) {
  const table = document.createElement('table');
  table.className = 'table table-sm table-hover table-bordered nowrap w-100';
  const top = GROUPS.map(
    (g) =>
      `<th colspan="${cols.filter((c) => c.group === g.key).length}" class="group-head dt-center" data-group="${g.key}" title="Click to collapse or expand">
         <span class="caret">▾</span> ${esc(g.title)}</th>`,
  ).join('');
  const idCols = cols.filter((c) => c.group === 'id');
  table.innerHTML = `<thead>
      <tr>${idCols.map((c) => `<th rowspan="2">${c.title}</th>`).join('')}${top}</tr>
      <tr>${cols.filter((c) => c.group !== 'id').map((c) => `<th>${c.title}</th>`).join('')}</tr>
    </thead>`;
  container.replaceChildren(table);
  return table;
}

/**
 * Create the table. Returns the DataTables API instance.
 * @param {HTMLElement} container
 * @param {{ onDraw?: () => void }} hooks
 */
export function createTable(container, { onDraw } = {}) {
  const cols = columnDefs();
  const el = buildTable(container, cols);
  const indexes = (pred) => cols.map((c, i) => (pred(c) ? i : -1)).filter((i) => i >= 0);
  const collapsed = new Set();
  const hidden = new Set();

  // A group's columns are visible unless the group is hidden; when collapsed only its key column shows.
  const applyVisibility = (dt) => {
    for (const g of GROUPS) {
      cols.forEach((c, i) => {
        if (c.group !== g.key) return;
        const show = !hidden.has(g.key) && (c.role === 'key' || !collapsed.has(g.key));
        if (dt.column(i).visible() !== show) dt.column(i).visible(show, false);
      });
      const head = container.querySelector(`th.group-head[data-group="${g.key}"] .caret`);
      if (head) head.textContent = collapsed.has(g.key) ? '▸' : '▾';
    }
    dt.columns.adjust().draw(false);
  };

  const groupButton = (g) => ({
    text: g.title,
    className: 'btn-sm active',
    attr: { title: `Show or hide ${g.title}` },
    action(e, dt, node) {
      if (hidden.has(g.key)) hidden.delete(g.key);
      else hidden.add(g.key);
      this.active(!hidden.has(g.key));
      applyVisibility(dt);
    },
  });

  const dt = new DataTable(el, {
    data: [],
    columns: cols.map(({ group, role, ...c }) => c),
    order: [], // keep the data order: largest cost change first
    ordering: { indicators: false, handler: false }, // ColumnControl's order buttons do the sorting
    columnControl: ccText,
    deferRender: true,
    pageLength: 50,
    lengthMenu: [25, 50, 100, 250, 500],
    scrollX: true,
    fixedColumns: { start: 1 },
    autoWidth: false,
    layout: {
      topStart: {
        buttons: [
          { extend: 'colvis', text: 'Columns', className: 'btn-sm', columns: cols.map((_, i) => i).slice(1) },
          ...GROUPS.map(groupButton),
          {
            text: 'Collapse all',
            className: 'btn-sm',
            action(e, dt) {
              const all = GROUPS.every((g) => collapsed.has(g.key));
              GROUPS.forEach((g) => (all ? collapsed.delete(g.key) : collapsed.add(g.key)));
              this.text(all ? 'Collapse all' : 'Expand all');
              applyVisibility(dt);
            },
          },
        ],
      },
      topEnd: 'search',
      bottomStart: ['pageLength', 'info'],
      bottomEnd: 'paging',
    },
    language: {
      search: '',
      searchPlaceholder: 'Search all columns',
      info: '_TOTAL_ SKUs shown',
      infoFiltered: ' of _MAX_',
      infoEmpty: '0 SKUs shown',
      zeroRecords: 'No rows match',
      emptyTable: 'No data',
    },
    rowCallback(row, data) {
      row.classList.toggle('sev-error', data.severity === 'error');
      row.classList.toggle('sev-warn', data.severity === 'warn');
      // Shade Δ% cells by threshold (a class on the cell; CSS :has() was too slow).
      for (const span of row.querySelectorAll('span.pct')) {
        const td = span.parentElement;
        td.classList.toggle('cell-red', span.classList.contains('pct-red'));
        td.classList.toggle('cell-amber', span.classList.contains('pct-amber'));
      }
    },
  });

  // Group headings collapse their group to its Δ% (or Product type) column.
  container.addEventListener('click', (e) => {
    const th = e.target.closest('th.group-head');
    if (!th) return;
    const g = th.dataset.group;
    if (collapsed.has(g)) collapsed.delete(g);
    else collapsed.add(g);
    applyVisibility(dt);
  });

  if (onDraw) dt.on('draw', onDraw);
  return dt;
}

/** Replace the table's rows and refresh list filters (e.g. Status). */
export function setRows(dt, rows) {
  dt.clear().rows.add(rows).draw();
  dt.columns().columnControl.searchList('refresh');
}
