// Results table (DataTables). Cost changes come first: SKU, Status, Flags,
// then one group per price (Δ%, £ Δ, Now, New), then product details.
// Sorting and per-column filtering use DataTables' ColumnControl extension;
// Buttons hides or collapses groups. DataTables' own (framework-free) styling,
// adjusted in style.css to sit with Tailwind.

import DataTable from 'datatables.net-dt';
import type { Api, ColumnOptions } from 'datatables.net-dt';
import 'datatables.net-columncontrol-dt';
import 'datatables.net-fixedcolumns-dt';
import 'datatables.net-buttons-dt';
import 'datatables.net-buttons/js/buttons.colVis.mjs';

import 'datatables.net-dt/css/dataTables.dataTables.min.css';
import 'datatables.net-columncontrol-dt/css/columnControl.dataTables.min.css';
import 'datatables.net-fixedcolumns-dt/css/fixedColumns.dataTables.min.css';
import 'datatables.net-buttons-dt/css/buttons.dataTables.min.css';

import { PRICE_FIELDS, FIELD_LABELS, CURRENCY, formatMoney } from '../lib/config';
import { downloadSkus, exportName, type ExportFormat } from '../lib/exportSkus';
import { FLAG, DEFAULT_OPTIONS, type FlagName } from '../lib/flags';
import { STATUS, STATUS_ORDER, type Status } from '../lib/classify';
import type { FlagOptions, PriceField, ViewRow } from '../lib/types';
import { esc } from './dom';

/** Thresholds used to colour Δ% cells and in flag help; set through ResultsTable.setThresholds. */
let thresholds: FlagOptions = { ...DEFAULT_OPTIONS };

const SHORT: Record<FlagName, string> = {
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

// ---------- cell renderers (display HTML; raw values for sort, filter and type) ----------

type Render = (data: any, type: string, row: ViewRow) => string | number;

const num =
  (fmt: (v: number, row: ViewRow) => string): Render =>
  (v: number | null, type, row) =>
    type === 'display' ? (v == null ? '' : fmt(v, row)) : (v ?? '');

const money = (f: PriceField) => num((v) => formatMoney(f, v));
const signedMoney = (f: PriceField) => num((v) => formatMoney(f, v, true));
const newMoney = (f: PriceField) => num((v, row) => (row.changedFields.includes(f) ? `<b>${formatMoney(f, v)}</b>` : formatMoney(f, v)));

const pct = num((v) => {
  const a = Math.abs(v);
  const band = a >= thresholds.red ? ' pct-red' : a >= thresholds.amber ? ' pct-amber' : '';
  const dir = v > 0 ? ' pct-up' : v < 0 ? ' pct-down' : '';
  const text = v === 0 ? '0.0%' : `${v > 0 ? '▲ +' : '▼ −'}${a.toFixed(1)}%`;
  return `<span class="pct${band}${dir}">${text}</span>`;
});

/** Colour per status (tag-* and accent-* classes in style.css), shared with the summary cards. */
export type StatusStyle = 'warning' | 'secondary' | 'success' | 'info' | 'primary' | 'danger';
export const STATUS_STYLE: Record<Status, StatusStyle> = {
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
const STATUS_HELP: Record<Status, string> = {
  [STATUS.UPDATED]: 'On the price list and live in Brightpearl, and at least one price differs.\nAction: review the change.',
  [STATUS.UNCHANGED]: 'On the price list and live in Brightpearl, and every compared price is the same.\nNo action needed.',
  [STATUS.NEW]: 'On the price list but not found in Brightpearl under any brand.\nAction: create the product in Brightpearl.',
  [STATUS.RELISTED_DISC]: 'On the price list but discontinued in Brightpearl, so the supplier still makes it.\nAction: reinstate it in Brightpearl, or fix the data.',
  [STATUS.RELISTED_ARCH]: 'On the price list but archived in Brightpearl.\nAction: decide whether to bring it back.',
  [STATUS.BUNDLE]: 'A bundle SKU (ending in X and a number) in Brightpearl that is not on the price list.\nAction: it may need repricing from its single-item price.',
  [STATUS.MISSING]: 'Live in Brightpearl but not on the price list.\nAction: candidate to discontinue; check with the supplier.',
  [STATUS.CONFLICT]: 'The SKU is on more than one Brightpearl product, and one of them is archived while another is not.\nAction: check the Brightpearl records and archive or fix the duplicate.',
  [STATUS.DISCONTINUED]: 'Discontinued in Brightpearl and not on the price list.\nExpected; no action needed.',
  [STATUS.ARCHIVED]: 'Archived in Brightpearl and not on the price list.\nExpected; no action needed.',
};

/** Hover text for each flag: what it suggests. Thresholds are read when the cell is drawn. */
function flagHelp(flag: string): string {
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
      return 'The SKU appears more than once in the price list, or on more than one Brightpearl product; only the first is used.\nAn error if the duplicates have different prices.';
    case FLAG.BRAND:
      return 'In Brightpearl this SKU belongs to a different brand from the one chosen.\nIt may be another brand\'s product with the same code, or the brand is set wrongly.';
    case FLAG.BELOW_COST:
      return 'The new retail price is below the new landed cost, so it would sell at a loss.';
    default:
      return '';
  }
}

const SEVERITY_NAME = { error: 'Error', warn: 'Warning' } as const;

/**
 * Status column: the status label first, then one label per flag.
 * Filters on the text of both; sorts errors first, then warnings, then by status order.
 */
function statusRender(_v: unknown, type: string, row: ViewRow): string {
  const status = row.status as Status;
  if (type === 'display') {
    const label = `<span class="tag tag-status tag-${STATUS_STYLE[status]}" tabindex="0" data-tip="${esc(`${row.status}\n${STATUS_HELP[status]}\n\nBrightpearl: ${row.bpState || 'not found'}`)}">${esc(row.status)}</span>`;
    const flags = row.flags.map((f) => {
      const tip = `${f.flag} (${SEVERITY_NAME[f.severity]})\n${flagHelp(f.flag)}\n\nThis SKU: ${f.detail}`;
      return `<span class="tag tag-flag-${f.severity}" tabindex="0" data-tip="${esc(tip)}">${SHORT[f.flag as FlagName]}</span>`;
    });
    return [label, ...flags].join('');
  }
  if (type === 'sort' || type === 'type') {
    return `${2 - row.severityRank}${String(STATUS_ORDER.indexOf(status)).padStart(2, '0')}`;
  }
  // Searchable by the short label shown and by the full flag name.
  return `${row.status} ${row.flags.map((f) => (SHORT[f.flag as FlagName] === f.flag ? f.flag : `${SHORT[f.flag as FlagName]} ${f.flag}`)).join(' ')}`;
}

/** Product name at a fixed width; long names are cut with an ellipsis and shown in full on hover. */
function nameRender(v: string | null, type: string): string {
  if (type !== 'display') return v ?? '';
  return v ? `<span class="name-cell" data-tip="${esc(v)}">${esc(v)}</span>` : '';
}

// ---------- columns ----------

// Controls go on the column-title row (header row 1), not the group row above it.
const cc = (search: string) =>
  ({ target: 1, content: ['order', ['orderAsc', 'orderDesc', 'orderClear', 'spacer', search, 'searchClear']] }) as ColumnOptions['columnControl'];
const ccText = cc('searchText');
const ccNumber = cc('searchNumber');
const ccList = cc('searchList');

type GroupKey = PriceField | 'id' | 'details';
type ColumnDef = ColumnOptions & { data: string; title: string; group: GroupKey; role?: 'key' | 'detail' };

/** Column definitions, with the group each belongs to (for collapse / hide). */
function columnDefs(): ColumnDef[] {
  const cols: ColumnDef[] = [
    { data: 'sku', title: 'SKU', render: DataTable.render.text(), columnControl: ccText, group: 'id', className: 'col-sku' },
    { data: 'itemName', title: 'Product name', render: nameRender, columnControl: ccText, group: 'id', className: 'col-name' },
    { data: 'status', title: 'Status', render: statusRender, type: 'string', columnControl: ccText, group: 'id', className: 'col-status' },
  ];
  for (const f of PRICE_FIELDS) {
    const L = FIELD_LABELS[f];
    cols.push(
      { data: `${f}_pct`, title: `${L}: Δ%`, render: pct, type: 'num', className: 'dt-right col-price', columnControl: ccNumber, group: f, role: 'key' },
      { data: `${f}_diff`, title: `${L}: ${CURRENCY[f]} Δ`, render: signedMoney(f), type: 'num', className: 'dt-right col-price', columnControl: ccNumber, group: f, role: 'detail' },
      { data: `${f}_cur`, title: `${L}: Now`, render: money(f), type: 'num', className: 'dt-right col-price', columnControl: ccNumber, group: f, role: 'detail' },
      { data: `${f}_new`, title: `${L}: New`, render: newMoney(f), type: 'num', className: 'dt-right col-price', columnControl: ccNumber, group: f, role: 'detail' },
    );
  }
  cols.push(
    { data: 'productType', title: 'Product type', render: DataTable.render.text(), columnControl: ccText, group: 'details', role: 'key' },
    { data: 'onHand', title: 'On hand', render: num((v) => String(v)), type: 'num', className: 'dt-right', columnControl: ccNumber, group: 'details', role: 'detail' },
    { data: 'bpState', title: 'Brightpearl', render: DataTable.render.text(), columnControl: ccList, group: 'details', role: 'detail' },
  );
  return cols;
}

const GROUPS: Array<{ key: GroupKey; title: string }> = [...PRICE_FIELDS.map((f) => ({ key: f, title: FIELD_LABELS[f] })), { key: 'details', title: 'Details' }];

/** Two header rows: group titles (clickable to collapse), then column titles. */
function buildTable(container: HTMLElement, cols: ColumnDef[]): HTMLTableElement {
  const table = document.createElement('table');
  table.className = 'display compact cell-border nowrap';
  table.style.width = '100%';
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

/** Rows per page offered; -1 is "All". */
const PAGE_LENGTHS = [25, 50, 100, 250, 500, -1];
/** Page lengths from this many rows up get the loading overlay before they are drawn. */
const BUSY_FROM = 250;

export interface ResultsTableOptions {
  /** What the export is of, for its file name (e.g. "Beal, Petzl"). */
  exportScope?: () => string;
}

/** The results table: DataTables plus group collapse / hide, a top scrollbar and SKU export. */
export class ResultsTable {
  readonly dt: Api<ViewRow>;
  private readonly cols = columnDefs();
  private readonly collapsed = new Set<GroupKey>();
  private readonly hidden = new Set<GroupKey>();
  private readonly overlay: HTMLElement;
  private readonly overlayText: HTMLElement;
  /** True while busy() runs its work: draws then go ahead instead of being deferred. */
  private inBusy = false;
  private drawPending = false;
  /** Bumped when row content changes, so cached column widths are measured again. */
  private dataVersion = 0;
  private widthCache: { key: string; columnsKey: string; natural: number[] } | null = null;
  private fitFrame = 0;
  private columnsChanged = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly opts: ResultsTableOptions = {},
  ) {
    const table = buildTable(container, this.cols);
    const self = this;

    const groupButton = (g: { key: GroupKey; title: string }) => ({
      text: g.title,
      attr: { title: `Show or hide ${g.title}` },
      init(this: any) {
        this.active(true);
      },
      action(this: any) {
        if (self.hidden.has(g.key)) self.hidden.delete(g.key);
        else self.hidden.add(g.key);
        this.active(!self.hidden.has(g.key));
        self.applyVisibility();
      },
    });

    this.dt = new DataTable<ViewRow>(table, {
      data: [],
      columns: this.cols.map(({ group: _g, role: _r, ...c }) => c),
      order: [], // keep the data order: largest cost change first
      ordering: { indicators: false, handler: false }, // ColumnControl's order buttons do the sorting
      columnControl: ccText,
      deferRender: true,
      searchDelay: 300, // with many rows on the page each draw is slow: wait for typing to pause
      pageLength: 50,
      lengthMenu: PAGE_LENGTHS.map((n) => (n === -1 ? { label: 'All', value: -1 } : n)),
      scrollX: true,
      fixedColumns: { start: 1 },
      autoWidth: false, // widths are set by fitColumns
      layout: {
        topStart: {
          buttons: [
            { extend: 'colvis', text: 'Columns', columns: this.cols.map((_, i) => i).slice(1) },
            ...GROUPS.map(groupButton),
            {
              text: 'Collapse all',
              action(this: any) {
                const all = GROUPS.every((g) => self.collapsed.has(g.key));
                GROUPS.forEach((g) => (all ? self.collapsed.delete(g.key) : self.collapsed.add(g.key)));
                this.text(all ? 'Collapse all' : 'Expand all');
                self.applyVisibility();
              },
            },
            {
              extend: 'collection',
              text: 'Export SKUs',
              className: 'buttons-export',
              attr: { title: 'Download the SKUs of every row matching the current filters, search and sort' },
              buttons: [
                { text: 'CSV (.csv)', action: () => void self.exportSkus('csv') },
                { text: 'Excel (.xlsx)', action: () => void self.exportSkus('xlsx') },
              ],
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
        lengthMenu: '_MENU_ per page',
        info: '_TOTAL_ SKUs shown',
        infoFiltered: ' of _MAX_',
        infoEmpty: '0 SKUs shown',
        zeroRecords: 'No rows match',
        emptyTable: 'No data',
      },
      rowCallback(row: HTMLElement, data: ViewRow) {
        row.classList.toggle('sev-error', data.severity === 'error');
        row.classList.toggle('sev-warn', data.severity === 'warn');
        // Shade Δ% cells by threshold (a class on the cell; CSS :has() was too slow).
        for (const span of row.querySelectorAll('span.pct')) {
          const td = span.parentElement!;
          td.classList.toggle('cell-red', span.classList.contains('pct-red'));
          td.classList.toggle('cell-amber', span.classList.contains('pct-amber'));
        }
      },
    } as any);

    // Group headings collapse their group to its Δ% (or Product type) column.
    container.addEventListener('click', (e) => {
      const th = (e.target as Element).closest<HTMLElement>('th.group-head');
      if (!th) return;
      const g = th.dataset.group as GroupKey;
      if (this.collapsed.has(g)) this.collapsed.delete(g);
      else this.collapsed.add(g);
      this.applyVisibility();
    });

    addTopScrollbar(this.dt);

    // Loading overlay for slow work (many rows, export), so the page shows it is busy.
    this.overlay = document.createElement('div');
    this.overlay.className = 'table-busy hidden';
    this.overlay.setAttribute('role', 'status');
    this.overlay.innerHTML = '<div class="table-busy-box"><div class="spinner"></div><div class="table-busy-text text-sm"></div></div>';
    this.overlayText = this.overlay.querySelector('.table-busy-text')!;
    container.append(this.overlay);

    // A draw of many rows (sorting, filtering or searching with "All", 250 or 500 per
    // page) takes a second or two: cancel it and draw again behind the overlay.
    this.dt.on('preDraw', () => {
      if (this.inBusy || this.rowsToDraw() < BUSY_FROM) return true;
      if (!this.drawPending) {
        this.drawPending = true;
        void this.busy(`Updating ${this.rowsToDraw().toLocaleString()} rows…`, () => {
          this.drawPending = false;
          this.dt.draw(false);
        });
      }
      return false;
    });

    // Changing the page length gets its own message. DataTables' own change handler
    // would draw at once, so it is stopped here.
    container.addEventListener(
      'change',
      (e) => {
        const select = (e.target as Element).closest<HTMLSelectElement>('.dt-length select');
        if (!select) return;
        const len = Number(select.value);
        if (len !== -1 && len < BUSY_FROM) return;
        e.stopPropagation();
        const rows = this.dt.rows({ search: 'applied' }).count();
        void this.busy(len === -1 ? `Loading all ${rows.toLocaleString()} rows…` : `Loading ${len} rows per page…`, () => this.dt.page.len(len).draw(false));
      },
      true,
    );

    // Lay the columns out after every draw and whenever DataTables re-sizes them, and
    // again on the next frame, after anything DataTables itself still does to the widths.
    this.dt.on('draw column-sizing', () => {
      this.fitColumns();
      this.scheduleFit();
    });
    // Columns are shown and hidden one at a time, so anything measured meanwhile is
    // wrong: measure afresh on the next frame, when they are all done.
    this.dt.on('column-visibility', () => {
      this.columnsChanged = true;
      this.scheduleFit();
    });
    // DataTables only notices the window resizing; this catches the table's own space
    // changing for any reason (a sidebar opening, being shown after being hidden).
    new ResizeObserver(() => this.scheduleFit()).observe(this.dt.table().container().querySelector('.dt-scroll')!);
    // Text widths change once web fonts have loaded.
    document.fonts?.addEventListener?.('loadingdone', () => {
      this.dataVersion++;
      this.scheduleFit();
    });
  }

  /**
   * Show the loading overlay, let the browser paint it, run the work, then hide it.
   * The work itself still blocks, but the page shows why it is waiting.
   */
  async busy(text: string, work: () => void): Promise<void> {
    this.overlayText.textContent = text;
    this.overlay.classList.remove('hidden');
    this.container.setAttribute('aria-busy', 'true');
    // Two frames: the first schedules the paint, the second runs after it.
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    this.inBusy = true;
    try {
      work();
    } finally {
      this.inBusy = false;
      // Hide once the browser has laid out what the work drew.
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      this.overlay.classList.add('hidden');
      this.container.removeAttribute('aria-busy');
    }
  }

  /** How many rows the next draw puts on the page. */
  private rowsToDraw(): number {
    const len = this.dt.page.len();
    const total = this.dt.rows({ search: 'applied' }).count();
    return len === -1 ? total : Math.min(len, total);
  }

  /** The SKUs of every row matching the current filters, search and sort, all pages. */
  currentSkus(): string[] {
    return (this.dt.rows({ search: 'applied', order: 'applied' }).data().toArray() as ViewRow[]).map((r) => r.sku);
  }

  /** Download the SKUs on the table (all pages) as one "SKU" column. */
  async exportSkus(format: ExportFormat): Promise<void> {
    const skus = this.currentSkus();
    await this.busy(`Exporting ${skus.length.toLocaleString()} SKUs…`, () => downloadSkus(skus, format, exportName(this.opts.exportScope?.() ?? '')));
  }

  /** Thresholds used to shade Δ% cells and in the flag help text. Redraw to apply. */
  static setThresholds(opts: FlagOptions): void {
    thresholds = { ...opts };
  }

  /** Replace the rows and refresh list filters (e.g. Status). */
  setRows(rows: ViewRow[]): void {
    this.dataVersion++;
    this.dt.clear().rows.add(rows).draw();
    (this.dt.columns() as any).columnControl.searchList('refresh');
  }

  /** The app's own filter (summary cards and switches), alongside DataTables' search and column filters. */
  setFilter(keep: (row: ViewRow) => boolean): void {
    (this.dt.search as any).fixed('app', (_data: unknown, row: ViewRow) => keep(row));
    this.dt.draw(false);
  }

  /** Row objects changed in place (flags): make DataTables re-read them for sorting, filtering and display. */
  invalidate(): void {
    this.dataVersion++;
    this.dt.rows().invalidate('data');
  }

  /** Clear the global search, column filters and sorting (back to largest change first). */
  clearFilters(): void {
    this.dt.search('');
    (this.dt.columns() as any).columnControl.searchClear();
    this.dt.order([]);
  }

  /**
   * Column widths. SKU, Product name, Status and Details get the width their content
   * needs; the visible price columns (GBP Cost, EUR Cost, Landed, List, Retail) share the rest equally.
   * They only grow past that share (all together, so they stay equal) when the widest
   * one's header or values would otherwise be cut off, and only then does the table
   * scroll sideways.
   *
   * DataTables pins each <col> to a pixel width after measuring the first row, and those
   * pins outlive collapsing and resizing (which left the price columns uneven), so the
   * pins are cleared, the natural widths measured, and new pins set here.
   */
  private fitColumns(): void {
    const wrap = this.dt.table().container();
    const body = wrap.querySelector<HTMLElement>('.dt-scroll-body');
    const bodyTable = body?.querySelector<HTMLTableElement>(':scope > table');
    const headTable = wrap.querySelector<HTMLTableElement>('.dt-scroll-head table');
    if (!body || !bodyTable || !headTable) return;

    type Col = { colEl: { css(prop: string, value: string): unknown } };
    const settings = this.dt.settings()[0] as unknown as { columns: Col[] };
    const visible = this.cols
      .map((def, i) => ({ def, col: settings.columns[i]!, shown: this.dt.column(i).visible() }))
      .filter((c) => c.shown);

    // Rounded down: browser zoom gives fractional widths, and rounding up would overflow.
    const available = Math.floor(body.getBoundingClientRect().width);
    if (!available) return; // hidden: the ResizeObserver calls again once it is shown

    // 1. Natural widths: unpinned, with the table only as wide as its content. Measuring
    //    lays out every row on the page, so the result is kept until the rows on the page,
    //    the visible columns or the row content change (sorting or resizing changes none).
    const columnsKey = `${this.dataVersion}|${visible.map((v) => this.cols.indexOf(v.def)).join(',')}`;
    const pageRows = (this.dt.rows({ page: 'current' }).indexes().toArray() as number[]).sort((a, b) => a - b);
    const key = `${columnsKey}|${pageRows.join(',')}`;
    const cache = this.widthCache;
    let natural: number[];
    if (cache?.key === key || (!pageRows.length && cache?.columnsKey === columnsKey)) {
      natural = cache.natural; // with "No rows match", keep the widths there were
    } else {
      for (const { col } of visible) {
        col.colEl.css('width', '');
        col.colEl.css('minWidth', '');
      }
      // Without rows only the header can be measured.
      const from = pageRows.length ? bodyTable : headTable;
      const cells = pageRows.length ? [...(bodyTable.tBodies[0]?.rows[0]?.cells ?? [])] : leafHeaders(headTable);
      if (cells.length !== visible.length) return; // mid-change: a draw follows
      if (from === headTable) for (const c of headTable.querySelectorAll<HTMLElement>(':scope > colgroup > col')) c.removeAttribute('style');
      from.style.tableLayout = 'auto';
      from.style.width = 'max-content';
      natural = cells.map((c) => c.getBoundingClientRect().width);
      this.widthCache = { key, columnsKey, natural };
    }

    // 2. The price columns are all the same width: an equal share of what is left,
    //    or, if that would cut off the widest one's header or values, that width.
    const isPrice = visible.map(({ def }) => String(def.className ?? '').includes('col-price'));
    const priceCount = isPrice.filter(Boolean).length;
    const spare = available - natural.reduce((t, w, k) => (isPrice[k] ? t : t + Math.ceil(w)), 0);
    const widest = Math.ceil(Math.max(0, ...natural.filter((_, k) => isPrice[k])));
    const priceWidth = Math.max(widest, Math.floor(spare / Math.max(priceCount, 1)));
    const widths = natural.map((w, k) => (isPrice[k] ? priceWidth : Math.ceil(w)));
    // Rounding leftovers, or all the spare room when no price column shows, go to the last other column.
    const left = available - widths.reduce((t, w) => t + w, 0);
    if (left > 0) widths[Math.max(0, isPrice.lastIndexOf(false))]! += left;

    // 3. Pin the columns, and give the separate header table exactly the same columns and
    //    width. DataTables leaves its own pixel widths on the header (and on its wrapper),
    //    which go stale when the table is resized, so all of them are set here.
    visible.forEach(({ col }, k) => {
      col.colEl.css('width', `${widths[k]}px`);
      col.colEl.css('minWidth', `${widths[k]}px`);
    });
    const colgroup = bodyTable.querySelector(':scope > colgroup');
    const headColgroup = headTable.querySelector(':scope > colgroup');
    if (colgroup && headColgroup) headColgroup.replaceWith(colgroup.cloneNode(true));
    const total = `${widths.reduce((t, w) => t + w, 0)}px`;
    for (const t of [bodyTable, headTable]) {
      t.style.tableLayout = 'fixed';
      t.style.width = total;
    }
    const head = wrap.querySelector<HTMLElement>('.dt-scroll-head')!;
    const headInner = headTable.parentElement!;
    if (headInner !== head) {
      headInner.style.width = total;
      headInner.style.paddingRight = '0px';
    }
    head.scrollLeft = body.scrollLeft;
  }

  /** Lay the columns out again on the next frame, once however many times it is asked for. */
  private scheduleFit(): void {
    if (this.fitFrame) return;
    this.fitFrame = requestAnimationFrame(() => {
      this.fitFrame = 0;
      if (this.columnsChanged) this.widthCache = null;
      this.columnsChanged = false;
      this.fitColumns();
    });
  }

  /** A group's columns show unless it is hidden; when collapsed only its key column shows. */
  private applyVisibility(): void {
    // With many rows on the page this is slow: do it all behind the loading overlay.
    if (!this.inBusy && this.rowsToDraw() >= BUSY_FROM) {
      void this.busy('Updating columns…', () => this.applyVisibility());
      return;
    }
    for (const g of GROUPS) {
      this.cols.forEach((c, i) => {
        if (c.group !== g.key) return;
        const show = !this.hidden.has(g.key) && (c.role === 'key' || !this.collapsed.has(g.key));
        if (this.dt.column(i).visible() !== show) this.dt.column(i).visible(show, false);
      });
      const caret = this.container.querySelector(`th.group-head[data-group="${g.key}"] .caret`);
      if (caret) caret.textContent = this.collapsed.has(g.key) ? '▸' : '▾';
    }
    this.dt.columns.adjust().draw(false);
  }
}

/** The header cell of each visible column, in order: the full-height ones, then the second row's. */
function leafHeaders(table: HTMLTableElement): HTMLTableCellElement[] {
  const [top, second] = table.tHead?.rows ?? [];
  return [...(top?.cells ?? [])].filter((c) => c.rowSpan > 1).concat([...(second?.cells ?? [])]);
}

/** A second horizontal scrollbar above the table, kept in step with the table body. */
function addTopScrollbar(dt: Api<ViewRow>): void {
  const wrap = dt.table().container();
  const scroll = wrap.querySelector('.dt-scroll')!;
  const body = wrap.querySelector<HTMLElement>('.dt-scroll-body')!;
  const bar = document.createElement('div');
  bar.className = 'top-scroll';
  const inner = document.createElement('div');
  bar.append(inner);
  // Inside .dt-scroll, next to the header, so both can stick to the top of the window
  // while the table is scrolled past (see style.css).
  scroll.prepend(bar);

  // Copy the position across, and remember it so that side's own scroll event (which
  // arrives a frame later) is recognised as the echo and not copied back, which made
  // the two bars fight while dragging.
  const echo = new Map<HTMLElement, number>();
  const sync = (from: HTMLElement, to: HTMLElement) => () => {
    const x = from.scrollLeft;
    const e = echo.get(from);
    echo.delete(from);
    if (e !== undefined && Math.abs(e - x) < 1) return;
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
    // The sticky header sits just below the bar.
    wrap.style.setProperty('--top-scroll-h', `${bar.hidden ? 0 : bar.offsetHeight}px`);
  };
  dt.on('draw column-visibility.dt', () => requestAnimationFrame(resize));
  const observer = new ResizeObserver(resize);
  observer.observe(body);
  observer.observe(body.querySelector(':scope > table')!); // the scroll range follows the table's width
}
