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
  [FLAG.MISSING_NEW]: FLAG.MISSING_NEW,
  [FLAG.MISSING_CURRENT]: FLAG.MISSING_CURRENT,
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

/** Hover text for each status: what it means and what to do. Rules as in SPEC.md. */
const STATUS_HELP = {
  [STATUS.UPDATED]: 'On the price list and live in Brightpearl, and at least one price differs.\nAction: review the change.',
  [STATUS.UNCHANGED]: 'On the price list and live in Brightpearl, and every compared price is the same.\nNo action needed.',
  [STATUS.NEW]: 'On the price list but not in any Brightpearl export.\nAction: create the product in Brightpearl.',
  [STATUS.RELISTED_DISC]: 'On the price list but discontinued in Brightpearl, so the supplier still makes it.\nAction: reinstate it in Brightpearl, or fix the data.',
  [STATUS.RELISTED_ARCH]: 'On the price list but archived in Brightpearl.\nAction: decide whether to bring it back.',
  [STATUS.BUNDLE]: 'A bundle SKU (ending in X and a number) in Brightpearl that is not on the price list.\nAction: it may need repricing from its single-item price.',
  [STATUS.MISSING]: 'Live in Brightpearl but not on the price list.\nAction: candidate to discontinue; check with the supplier.',
  [STATUS.CONFLICT]: 'In both the Archived and default exports, or in the Live export but not the default one.\nAction: check the Brightpearl record or re-export; the exports may have been taken at different times.',
  [STATUS.DISCONTINUED]: 'Discontinued in Brightpearl and not on the price list.\nExpected; no action needed.',
  [STATUS.ARCHIVED]: 'Archived in Brightpearl and not on the price list.\nExpected; no action needed.',
};

/** Hover text for each flag: what it suggests. Thresholds are read when the cell is drawn. */
function flagHelp(flag) {
  switch (flag) {
    case FLAG.LARGE:
      return `A price moved by ${thresholds.red}% or more, up or down.\nCheck the change is intended before loading.`;
    case FLAG.NOTABLE:
      return `A price moved by ${thresholds.amber}% to under ${thresholds.red}%.\nWorth a glance; usually a normal price rise.`;
    case FLAG.DECREASE:
      return 'A price went down. Suppliers rarely cut prices, so check it is not a mistake.';
    case FLAG.DECIMAL:
      return 'The new price is about 10× or 100× the current one (or a tenth or hundredth of it).\nLikely a misplaced decimal point.';
    case FLAG.MISSING_NEW:
      return 'The price list has a blank, zero or negative price.\nFix the price list before loading.';
    case FLAG.MISSING_CURRENT:
      return 'Brightpearl has no current price (blank or 0), so no % change can be worked out.\nCheck the product in Brightpearl.';
    case FLAG.DUPLICATE:
      return 'The SKU appears more than once in a file; only the first row is used.\nAn error if the duplicate rows have different prices.';
    case FLAG.BRAND:
      return 'The Brand differs from most products in the export.\nIt may be another brand\'s product, or the brand is set wrongly.';
    case FLAG.BELOW_COST:
      return 'The new retail price is below the new landed cost, so it would sell at a loss.';
    default:
      return '';
  }
}

const SEVERITY_NAME = { error: 'Error', warn: 'Warning' };

/**
 * Status column: the status label first, then one label per flag.
 * Filters on the text of both; sorts errors first, then warnings, then by status order.
 */
function statusRender(_v, type, row) {
  if (type === 'display') {
    const status = `<span class="tag tag-status tag-${STATUS_STYLE[row.status]}" tabindex="0" data-tip="${esc(`${row.status}\n${STATUS_HELP[row.status]}\n\nBrightpearl: ${row.bpState || 'not in any export'}`)}">${esc(row.status)}</span>`;
    const flags = row.flags.map((f) => {
      const tip = `${f.flag} (${SEVERITY_NAME[f.severity]})\n${flagHelp(f.flag)}\n\nThis SKU: ${f.detail}`;
      return `<span class="tag tag-flag-${f.severity}" tabindex="0" data-tip="${esc(tip)}">${SHORT[f.flag]}</span>`;
    });
    return [status, ...flags].join('');
  }
  if (type === 'sort' || type === 'type') {
    return `${2 - row.severityRank}${String(STATUS_ORDER.indexOf(row.status)).padStart(2, '0')}`;
  }
  // Searchable by the short label shown and by the full flag name.
  return `${row.status} ${row.flags.map((f) => (SHORT[f.flag] === f.flag ? f.flag : `${SHORT[f.flag]} ${f.flag}`)).join(' ')}`;
}

/** Product name at a fixed width; long names are cut with an ellipsis and shown in full on hover. */
function nameRender(v, type) {
  if (type !== 'display') return v ?? '';
  return v ? `<span class="name-cell" data-tip="${esc(v)}">${esc(v)}</span>` : '';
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
    { data: 'itemName', title: 'Product name', render: nameRender, columnControl: ccText, group: 'id', className: 'col-name' },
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
    autoWidth: true, // re-measure columns after collapsing or hiding groups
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

  addTopScrollbar(dt);
  if (onDraw) dt.on('draw', onDraw);
  return dt;
}

/** A second horizontal scrollbar above the table, kept in step with the one below. */
function addTopScrollbar(dt) {
  const wrap = dt.table().container();
  const scroll = wrap.querySelector('.dt-scroll');
  const body = wrap.querySelector('.dt-scroll-body');
  const bar = document.createElement('div');
  bar.className = 'top-scroll';
  const inner = document.createElement('div');
  bar.append(inner);
  scroll.before(bar);

  // Copy the position across, and remember it so that side's own scroll event (which
  // arrives a frame later) is recognised as the echo and not copied back, which made
  // the two bars fight while dragging.
  const echo = new Map();
  const sync = (from, to) => () => {
    const x = from.scrollLeft;
    if (echo.has(from) && Math.abs(echo.get(from) - x) < 1) {
      echo.delete(from);
      return;
    }
    echo.delete(from);
    if (Math.abs(to.scrollLeft - x) < 1) return;
    echo.set(to, x);
    to.scrollLeft = x;
  };
  bar.addEventListener('scroll', sync(bar, body), { passive: true });
  body.addEventListener('scroll', sync(body, bar), { passive: true });

  // Match the table's width; hide the bar when there is nothing to scroll.
  const resize = () => {
    inner.style.width = `${body.scrollWidth}px`;
    bar.style.width = `${body.clientWidth}px`;
    bar.hidden = body.scrollWidth <= body.clientWidth + 1;
    bar.scrollLeft = body.scrollLeft;
  };
  dt.on('draw column-visibility.dt', () => requestAnimationFrame(resize));
  new ResizeObserver(resize).observe(body);
}

/** Replace the table's rows and refresh list filters (e.g. Status). */
export function setRows(dt, rows) {
  dt.clear().rows.add(rows).draw();
  dt.columns().columnControl.searchList('refresh');
}
