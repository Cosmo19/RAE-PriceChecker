# Price List Comparison Tool — Specification

Dec 7, 2026 · Cosmo

## Overview

A local, browser-only tool that compares an incoming supplier price list against current Brightpearl exports for one brand, classifies every SKU and flags likely pricing errors before prices are loaded.

- **Users:** buying and pricing staff reviewing next season's price lists (e.g. Black Diamond).
- **Runs:** locally as a static page. No backend; files never leave the machine.
- **Prices:** all ex-VAT, GBP. Prices are compared as uploaded; the tool never recalculates them.
- **Out of scope (v1):** writing back to Brightpearl, EUR cost checks, formula or markup recomputation, multi-brand price lists.

## Inputs

Four upload slots; analysis is blocked until slots 1 and 2 are filled.

| Slot | File | Required | Source |
|---|---|---|---|
| 1 | Incoming price list | Yes | Prepared spreadsheet, sheet with a `SKU` header (template sheet is named "Column headers") |
| 2 | Brightpearl default export (Live + Discontinued) | Yes | Brightpearl product export, filtered by brand |
| 3 | Brightpearl Live only | Recommended | Brightpearl product export |
| 4 | Brightpearl Archived | Recommended | Brightpearl product export |

Formats: `.xls` (BIFF8, as Brightpearl exports), `.xlsx` and `.csv`. The parser picks the first sheet containing a `SKU` header cell, not the first sheet by position.

### Column mapping

| Field | Price list header | Brightpearl header |
|---|---|---|
| SKU | `SKU` | `SKU` |
| GBP cost | `Price (GBPCOST)` | `GBP Cost` |
| Landed cost | `Price (LANDCOST)` | `Landed GBP Cost` |
| List price | `Price (LIST)` | `List Price` |
| Retail price | `Price (RETAIL)` | `Retail price` |
| EUR cost | `Price (EURCOST)` | none, ignored in v1 |

Brightpearl context columns carried into results: `Product ID`, `Item name`, `Brand`, `Product type`, `On hand`.

Mappings live in `config.js`. If a required header is missing, the upload card shows a dropdown to map it manually; matching is by exact header name, never by column position (the export repeats `Length` and `Volume`).

## Data cleaning

Every value is normalised before matching, and the original value is kept for display.

**SKU**

- Always read as text (never let Excel turn `012345` into `12345` or `1.23E+11`).
- Trim ends, replace non-breaking spaces with spaces, collapse repeated spaces, strip a leading apostrophe, upper-case.
- Internal spaces are kept: `4240 X10` stays `4240 X10`.
- Blank SKU → row excluded and counted in the upload summary.

**Prices**

- Strip `£`, `€` and thousands commas; parse to a number rounded to 2 dp.
- Blank and non-numeric (`--`, `N/A`) become null, never 0. A real 0 stays 0 and is flagged.

**Other numbers** (`On hand`): non-numeric → null.

**Duplicates:** a SKU appearing twice in one file is kept once (first row) and flagged `Duplicate SKU`, with a warning if the duplicate rows' prices differ.

## Classification

Each SKU in any file gets exactly one status, derived from set membership. Brightpearl exports carry no status column, so status comes from which slot a file is in.

Sets: **P** = price list, **LD** = Live + Discontinued export, **L** = Live-only export, **A** = Archived export.

Derived: **Live** = LD ∩ L. **Discontinued** = LD − L. If slot 3 is empty, LD rows are "Live/Discontinued" and the split is skipped.

| Status | Rule | Action it prompts |
|---|---|---|
| Updated | in P and Live, any mapped price differs | Review the change |
| Unchanged | in P and Live, all mapped prices equal | None (collapsed by default) |
| New | in P only | Create in Brightpearl |
| Re-listed (Discontinued) | in P and Discontinued | Supplier still makes it; reinstate or fix data |
| Re-listed (Archived) | in P and A | Decide whether to bring back |
| Bundle – not on price list | in LD, not in P, SKU matches `X<n>` | May need repricing |
| Missing from price list | in Live, not in P, not a bundle | Candidate to discontinue |
| Conflict | in A and LD, or in L but not LD | Brightpearl data or export timing problem |

Discontinued or Archived SKUs not in P are not shown by default (expected), but a toggle reveals them.

Upload summary shows counts per set (Live n, Discontinued n, Archived n, price list n) before analysis, and warns when L is not a subset of LD or when `Brand` values differ within an export.

## Price comparison and flags

For every matched SKU and each of the four price fields, the tool shows current, new, £ difference and Δ% = (new − current) ÷ current. GBP cost Δ% is the default sort and chart measure.

Flags attach to rows with a severity; a row can carry several. Thresholds are sliders and re-flag live.

| Flag | Rule | Severity |
|---|---|---|
| Large change | \|Δ%\| ≥ 10% on any price field | Error |
| Notable change | \|Δ%\| ≥ 5% and < 10% | Warn |
| Price decrease | Δ% < 0 on any field | Warn |
| Decimal slip | new ÷ current within 2% of 10, 0.1, 100 or 0.01 | Error |
| Missing price | blank, zero or negative price in the price list | Error |
| Duplicate SKU | SKU repeated within one file | Warn (Error if prices differ) |
| Brand mismatch | `Brand` differs from the export's majority brand | Warn |
| Sells below cost (off by default) | new Retail < new Landed cost | Error |

When current is null or 0, Δ% is null and the row gets `Missing price` on the Brightpearl side instead.

Defaults: amber 5%, red 10%, decreases flagged at any size.

## User interface

Two screens, Bootstrap 5 styling, no navigation beyond Upload → Results and a Back button.

### Screen 1 — Upload

- Four cards (one per slot) with drag-and-drop and a file picker. Filenames containing `live`, `archived` or `discontinued` auto-suggest a slot.
- Each card, once loaded, shows filename, sheet used, row count, blank SKUs, duplicates, unmapped headers (with mapping dropdowns).
- Set summary and cross-file warnings (section Classification) above the **Analyse** button.
- **Analyse** is disabled until slots 1 and 2 are valid.

### Screen 2 — Results

- **Summary cards:** count per status (clickable as filters), count of Error and Warn flags, median GBP cost Δ%.
- **Threshold sliders:** amber %, red %, "sells below cost" toggle.
- **Charts (D3, linked to the table):**
  - Scatter: current vs new GBP cost, log axes, y = x reference line; brushing a region filters the table.
  - Histogram of GBP cost Δ%; clicking a bin filters the table.
  - Bar chart of counts by status.
- **Table (Tabulator):**
  - Columns: Status, Flags, SKU, Item name, Product type, On hand, then current / new / Δ% for GBP cost, Landed, List, Retail, then Review, Note.
  - Every column sortable; header filters per column (text, select for Status/Flags, numeric ranges for Δ%); global search.
  - Row colouring by highest flag severity; Δ% cells coloured by sign and threshold.
  - Virtual scrolling for 10,000+ rows.
- **Review:** Review column dropdown (Accept / Query / Reject) and free-text Note per row; saved to localStorage keyed by a hash of the uploaded files; "Clear review" button.
- **Export:** current filtered view to `.xlsx` and `.csv`, including status, flags, all prices, Δ%, review and note.

## Architecture

Vanilla JavaScript (ES modules) built with Vite, so dependencies are installed locally and the tool works offline.

| Dependency | Purpose |
|---|---|
| Vite | Dev server and production build to a static `dist/` folder |
| Bootstrap 5 | Layout and components |
| D3 v7 | Charts |
| SheetJS (`xlsx`, from the SheetJS CDN tarball) | Reading `.xls` / `.xlsx` / `.csv`, Excel export |
| Tabulator | Results table |
| Vitest | Unit tests for cleaning, classification and flags |

Data flow: files → `parse` → `normalise` → `classify` → `flag` → view model → table and charts. Steps from `normalise` to `flag` are pure functions with no DOM access.

```
price-compare/
  index.html
  src/
    main.js          app state, screen switching
    config.js        column mappings, thresholds, bundle pattern
    parse.js         SheetJS → raw rows, header detection
    normalise.js     SKU and price cleaning
    classify.js      set logic and statuses
    flags.js         flag rules
    upload.js        upload screen
    table.js         Tabulator setup
    charts.js        D3 scatter, histogram, bars
    review.js        localStorage review state
    export.js        xlsx / csv export
  tests/
    fixtures/        small sample files incl. the two provided
    *.test.js
  README.md
```

Tests cover every status rule and flag rule with hand-built fixtures, including edge cases: numeric SKUs, internal spaces, `--` values, duplicate headers, missing slot 3.

## Phases

Four phases, each ending in a working build you can test with real exports.

| Phase | Delivers | Done when |
|---|---|---|
| 1. Core | Upload screen, parsing, cleaning, classification, basic sortable table | Real Black Diamond exports load; status counts match a manual spot check of 20 SKUs |
| 2. Flags | Price comparison, all flag rules, threshold sliders, header filters, summary cards | Every flag rule has a passing test; a planted decimal slip and a 12% rise are flagged red |
| 3. Charts | D3 scatter, histogram and status bars linked to the table | Brushing the scatter filters the table and clearing restores it |
| 4. Review and export | Review column, notes, localStorage, xlsx/csv export | Review survives a page refresh; exported file reopens in Excel with all columns |

Later (not v1): Brightpearl import file of accepted price changes, EUR cost checks, multi-brand price lists.

## Development setup

Install these before the first Claude Code session.

| Tool | Why | Check |
|---|---|---|
| Node.js LTS (v22 or newer) + npm | Vite, dependencies, tests | `node -v`, `npm -v` |
| Git | Version history; Claude Code works best in a repo | `git --version` |
| Claude Code | Runs the build in the project folder (install per docs.claude.com) | `claude --version` |
| Code editor (VS Code or similar) | Reviewing changes | — |
| Chrome, Edge or Firefox (current) | Running the tool | — |
| Excel or LibreOffice | Opening fixtures and exports | — |

A GitHub (or similar) remote is optional; useful for backup and sharing with colleagues.

### Before kicking off

1. Create the folder and initialise it: `mkdir price-compare && cd price-compare && git init`.
2. Export this doc as Markdown and save it as `SPEC.md` in the folder root.
3. Put the sample files in `tests/fixtures/`: the Brightpearl export (`PRODUCT_LIST.xls`) and the price list template (`SKU_-__Prices_2.xls`).
4. Ideally add real exports for one brand (slots 2–4) and a filled price list, so phase 1 can be checked against real counts. Product exports hold no customer data, but keep them out of any public repo.
5. Run `claude` in the folder and ask it to read `SPEC.md` and start phase 1.

## Open item

- Bundle naming: confirm `X<n>` is the only bundle SKU pattern across brands.
