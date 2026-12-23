# Price List Comparison Tool

Compares an incoming supplier price list against Brightpearl's current products for one or more brands, classifies every SKU and flags likely pricing errors. The price list is read in the browser; Brightpearl data comes from the RAE product API. See [SPEC.md](SPEC.md) (written for the earlier export-upload version).

## Run it

```bash
npm install
cp .env.example .env   # then fill in RAE_ACC_REF and RAE_API_TOKEN
npm run dev            # http://localhost:5173
npm test               # unit tests
npm run typecheck      # TypeScript, strict
npm run build          # typecheck, then build into dist/
npm run preview        # serve dist/ with the API proxy
```

## Code layout

TypeScript (strict), no UI framework.

- `src/lib/` — the pipeline, pure and DOM-free: `parse` → `normalise` → `classify` → `flags` → `viewmodel`, plus `api` (product API) and `config`. Shared shapes are in `types.ts`.
- `src/components/` — one class per piece of UI, each rendering into a mount point in `index.html`: `UploadCard`, `MultiSelect` (the checkbox dropdown), `BrandPicker`, `SupplierPicker`, `LoadingOverlay`, `ResultsHeader`, `SummaryCards`, `ThresholdControls`, `ResultsTable`, `Tooltip`.
- `src/main.ts` — app state, and wiring the components together.
- `server/product-api.ts` — the API proxy (below).

## Product API

The browser calls `/api/product` on the same server. A small Vite plugin (`server/product-api.ts`) forwards that to `https://rae.tools/api/product-resource/product` and adds the `acc-ref` and `token` headers from `.env`, so the credentials never reach the browser or the built files. It runs under `npm run dev` and `npm run preview`; opening `dist/` with any other static server will not reach the API. When the tool moves into the internal tool base, that app's backend should serve the same `/api/product` route.

- `.env` is ignored by git; `.env.example` shows the variables. `RAE_API_URL` overrides the endpoint.
- **Fields requested** (`include=`): `sku, costPrice, eurCostPrice, landedCostPrice, listPrice, retailPrice, status, brandName, productTypeName, onHand`, plus the defaults `productId, productName, variant`. `costPrice`, `eurCostPrice` and `landedCostPrice` are staff-only, so the token must have staff access.
- **Brands.** The price list has no brand, so one or more are ticked in a searchable checkbox dropdown listing `src/lib/brands.json` (the brand the filename names is ticked for you). Each brand is fetched with its own `brandName=` request, up to 4 at once, and the results are combined. A product whose Brightpearl brand is none of the ticked brands is flagged "Brand"; a ticked brand that returns no products gets a warning.
- **Suppliers.** Under the brands, suppliers can be ticked as well as, or instead of, brands. The names come from `src/lib/suppliers.csv` (one column headed `company_name`; replace the file to update the list). Without that file, since the API has no supplier list, they are gathered when the page opens from one request for the `primarySupplierName` of every Live and Discontinued product (kept for the browser session). The names must match Brightpearl's primary supplier names exactly. Each ticked supplier is fetched with `primarySupplierName=` (staff only). A product counts as in scope if its brand is a ticked brand or the brand of a product a ticked supplier supplies; SKUs found outside that are flagged "Brand".
- **SKUs not found under the brand** are looked up by SKU (`sku=A,B,…`, 100 per request). Any found are compared as normal and flagged "Brand", so a product filed under another brand is not reported as New. SKUs containing `,` or `%` are skipped, since the API reads those as OR and wildcard.
- **Statuses** map to the sets the classifier uses: `LIVE` → Live, `DISCONTINUED` → Discontinued, `ARCHIVED` → Archived (`STATUS_SETS` in `src/lib/config.ts`). Any other status is treated as Discontinued and reported above the results.
- **Product name** is `productName`, with the option values from `variant` in brackets.

A sample price list: `node tests/make-samples.ts` writes one to `tests/fixtures/samples/`.

Product names, brands and types with garbled characters (“7Â½” for “7½”) are repaired as they are read (`src/lib/fixText.ts`). SKUs are left as they are, since they are matched exactly.

## Status

| Phase | State |
|---|---|
| 1. Core: upload, parsing, cleaning, classification, sortable table | Built; checked against real Beal files (kept out of git). Brightpearl now comes from the product API |
| 2. Flags: price comparison, flag rules, sliders, header filters, summary cards | Built; every flag rule tested, planted decimal slip and 12% rise flagged red |
| 3. Charts | Not started |
| 4. Review and export | Not started |

## Decisions made where SPEC.md is silent

- **Required columns.** Only `SKU` is required in the price list. Missing price columns get a mapping dropdown but do not block; prices are compared only on fields the price list has.
- **"Any mapped price differs".** A blank price-list value is not a change (it becomes a `Missing price` flag in phase 2). A price-list value where Brightpearl has none is a change.
- **Status precedence.** Conflict wins over every other status. With the API it means one SKU is on two Brightpearl products, one archived and one not.
- **Discontinued / Archived SKUs not on the price list** get their own statuses (`Discontinued – not on price list`, `Archived – not on price list`), hidden behind a toggle.
- **Bundle pattern** is `/\sX\d+$/` (a space, then `X` and digits at the end, e.g. `4240 X10`), in `src/lib/config.ts`. Still an open item in the spec.
- **Header row.** The first row with a cell exactly `SKU` (case-insensitive) is the header; repeated headers get ` (2)`, ` (3)` so `Length` / `Volume` stay addressable by name.

## Phase 2 decisions

- **DataTables instead of Tabulator** (requested after phase 2, overriding SPEC.md). Sorting and per-column filters use DataTables' ColumnControl menus: a tick-list for Status and Brightpearl state, "contains" text search for SKU, Flags and names, and greater / less / equal number search for every price and Δ% column. The search box top right is DataTables' own global search.
- **Native paging instead of virtual scrolling.** With 1,063 Beal SKUs, Scroller (DataTables' virtual scrolling) took 0.2–0.45 s per filter change and stuttered while scrolling, because DataTables re-measures the scrolling header on every redraw. Paging (50 rows per page, up to 500) brings filter changes to ~50 ms and scrolling to a steady 60 fps. Revisit if 10,000+ row lists become common.
- **Column groups.** Each price (GBP Cost, EUR Cost, Landed, List, Retail) is one group: Δ%, £ Δ (€ Δ for EUR Cost), Now, New. Click a group heading to collapse it to Δ% only; "Collapse all" does every group. The GBP Cost / EUR Cost / Landed / List / Retail / Details buttons hide or show a whole group, and "Columns" toggles any single column. SKU stays frozen on the left.
- **Currencies.** GBP Cost (`Price (GBPCOST)` ↔ `costPrice`) and EUR Cost (`Price (EURCOST)` ↔ `eurCostPrice`) are separate prices, so a price list in euros is compared on EUR Cost. A price is only compared when the price list has its column. The price list needs at least one of the two costs, not both: Analyse stays disabled until GBP Cost or EUR Cost is mapped, and a blank or 0 cost is only flagged when the other is missing too (likewise a cost Brightpearl lacks, unless no cost could be compared). Amounts show their symbol: € for EUR Cost, £ for the rest. The default sort and the median-change card use GBP Cost, or EUR Cost for rows with no GBP cost.
- **Labels** are GBP Cost, EUR Cost, Landed, List, Retail throughout; each column title carries its group (e.g. "Landed: Now") so it reads correctly when groups are collapsed or columns are picked individually.
- **Column order:** SKU, Product name, Status, then the price groups, then Details (Product type, On hand, Brightpearl). Status shows the status label first, then one label per flag; hovering a label explains what it means, what to do, and the detail for that SKU; it sorts errors first, then warnings, then by status, and its filter matches the status, the short labels and the full flag names.
- **Rows per page:** 25, 50, 100, 250, 500 or All. Drawing 250 or more rows takes a moment, so it happens behind a loading overlay on the table: changing the page length, and sorting, filtering or searching while that many rows are on the page. The search waits for typing to pause.
- **Export SKUs** (CSV or Excel) downloads one column headed `SKU` with the SKU of every row on the table: all pages, after the current filters, search and sort. The Excel file keeps SKUs as text, so leading zeros survive; the file is named after the brands or suppliers and the date.
- **Column widths:** SKU, Product name (about 15rem; longer names are cut off with …, and hovering shows the full name), Status and Details are as wide as their content. The visible price columns (GBP Cost, EUR Cost, Landed, List, Retail) are always the same width: an equal share of the rest of the table. They grow past that share only when the widest one's header or values would be cut off, and only then does the table scroll sideways. The columns are laid out again on every draw, whenever the table's space changes (window or container) and when columns are shown, hidden, collapsed or expanded; the header table always gets the same widths as the body.
- **Sticky header:** once the page scrolls past the top of the table, the sideways scrollbar and the column headings stay pinned to the top of the window until the table ends. When the tool sits under a fixed navbar, set `--results-sticky-top` (for example `#results-table { --results-sticky-top: 4rem; }`) to that navbar's height so the header sticks below it.
- **Flag labels:** "No new price" = blank, zero or negative price in the price list; "No current price" = Brightpearl's price is blank or 0, so no % change can be worked out.
- **Default order** is the largest absolute cost Δ% first; rows with no % change go last. "Clear filters and sort" returns to it.
- **Missing price** is split into *No new price* (price list) and *No current price* (Brightpearl) so they can be filtered apart. *No current price* fires when Brightpearl's price is blank or 0, which is also when Δ% is blank.
- **Large / Notable** use the slider thresholds (defaults 5% and 10%); a row can carry both when different prices fall in different bands. **Price decrease** fires at any size, as specified.
- **Unchanged rows** stay collapsed unless they carry a flag (e.g. a blank price), so an error is never hidden by the toggle.
- **Summary cards** count rows by highest severity (Rows with errors / warnings), not individual flags; both are clickable filters.

## Styling

Tailwind CSS 4 (via `@tailwindcss/vite`), with DataTables' own framework-free styling (`datatables.net-dt`) adjusted in `src/style.css`. Every text box and dropdown, DataTables' own included, uses the same `form-control` / `form-select` utilities defined there. There is no page header: the tool is meant to sit inside the internal tool base, which has its own. The font is Roboto, bundled from `@fontsource/roboto` (weights 400–700) so it needs no outside request.

## Privacy

Real exports and filled price lists go in `tests/fixtures/real/`, which git ignores. API credentials go in `.env`, which git also ignores.
