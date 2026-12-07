# Price List Comparison Tool

Compares an incoming supplier price list against Brightpearl exports for one brand, classifies every SKU and (from phase 2) flags likely pricing errors. Runs in the browser; files never leave the machine. See [SPEC.md](SPEC.md).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run build      # static build in dist/
npm run preview    # serve dist/ locally
```

`dist/` must be served over http (`npm run preview`, or any static server); browsers block ES modules opened straight from `file://`.

Sample files that hit every status: `node tests/make-samples.js` writes them to `tests/fixtures/samples/`.

## Status

| Phase | State |
|---|---|
| 1. Core: upload, parsing, cleaning, classification, sortable table | Built; checked against real Beal files (kept out of git) |
| 2. Flags: price comparison, flag rules, sliders, header filters, summary cards | Built; every flag rule tested, planted decimal slip and 12% rise flagged red |
| 3. Charts | Not started |
| 4. Review and export | Not started |

## Decisions made where SPEC.md is silent

- **Required columns.** Only `SKU` blocks a slot. Missing price or context columns get a mapping dropdown but do not block; prices are compared only on fields mapped in both files.
- **"Any mapped price differs".** A blank price-list value is not a change (it becomes a `Missing price` flag in phase 2). A price-list value where Brightpearl has none is a change.
- **Status precedence.** Conflict wins over every other status, so a SKU on the price list that is also in both Archived and the default export shows as Conflict.
- **Discontinued / Archived SKUs not on the price list** get their own statuses (`Discontinued – not on price list`, `Archived – not on price list`), hidden behind a toggle.
- **No slot 3.** Every SKU in the default export is treated as Live, so `Missing from price list` will include discontinued SKUs; the upload screen says so.
- **Bundle pattern** is `/\sX\d+$/` (a space, then `X` and digits at the end, e.g. `4240 X10`), in `src/config.js`. Still an open item in the spec.
- **Header row.** The first row with a cell exactly `SKU` (case-insensitive) is the header; repeated headers get ` (2)`, ` (3)` so `Length` / `Volume` stay addressable by name.
- **Filename hints.** `live` + `discontinued` → slot 2, `archive(d)` → 4, `discontinued` → 2, `live` → 3, `price` → 1.

## Phase 2 decisions

- **DataTables instead of Tabulator** (requested after phase 2, overriding SPEC.md). Sorting and per-column filters use DataTables' ColumnControl menus: a tick-list for Status and Brightpearl state, "contains" text search for SKU, Flags and names, and greater / less / equal number search for every price and Δ% column. The search box top right is DataTables' own global search.
- **Native paging instead of virtual scrolling.** With 1,063 Beal SKUs, Scroller (DataTables' virtual scrolling) took 0.2–0.45 s per filter change and stuttered while scrolling, because DataTables re-measures the scrolling header on every redraw. Paging (50 rows per page, up to 500) brings filter changes to ~50 ms and scrolling to a steady 60 fps. Revisit if 10,000+ row lists become common.
- **Column groups.** Each price (Cost, Landed, List, Retail) is one group: Δ%, £ Δ, Now, New. Click a group heading to collapse it to Δ% only; "Collapse all" does every group. The Cost / Landed / List / Retail / Details buttons hide or show a whole group, and "Columns" toggles any single column. SKU stays frozen on the left.
- **Labels** are Cost, Landed, List, Retail throughout; each column title carries its group (e.g. "Landed: Now") so it reads correctly when groups are collapsed or columns are picked individually.
- **Column order:** SKU, Product name, Status, then the price groups, then Details (Product type, On hand, Brightpearl). Status shows the status label first, then one label per flag; hovering a label explains what it means, what to do, and the detail for that SKU; it sorts errors first, then warnings, then by status, and its filter matches the status, the short labels and the full flag names.
- **Column widths:** SKU and Status are as wide as their content; Product name is fixed at about 15rem (longer names are cut off with …, and hovering shows the full name). Any spare width goes to the price columns, and widths are re-measured when groups are collapsed, expanded or hidden.
- **Flag labels:** "No new price" = blank, zero or negative price in the price list; "No current price" = Brightpearl's price is blank or 0, so no % change can be worked out.
- **Default order** is the largest absolute cost Δ% first; rows with no % change go last. "Clear filters and sort" returns to it.
- **Missing price** is split into *No new price* (price list) and *No current price* (Brightpearl) so they can be filtered apart. *No current price* fires when Brightpearl's price is blank or 0, which is also when Δ% is blank.
- **Large / Notable** use the slider thresholds (defaults 5% and 10%); a row can carry both when different prices fall in different bands. **Price decrease** fires at any size, as specified.
- **Unchanged rows** stay collapsed unless they carry a flag (e.g. a blank price), so an error is never hidden by the toggle.
- **Summary cards** count rows by highest severity (Rows with errors / warnings), not individual flags; both are clickable filters.

## Privacy

Real exports and filled price lists go in `tests/fixtures/real/`, which git ignores.
