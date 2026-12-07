// SheetJS -> raw rows. Finds the first sheet with a SKU header cell and reads
// the rows below it. Each cell is kept as { v, text } so that normalise.js can
// read SKUs as text and prices as numbers.

import * as XLSX from 'xlsx';
import { SKU_HEADER } from './config.js';

const isBinaryWorkbook = (b) =>
  (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) || // .xls (BIFF8 / CFB)
  (b[0] === 0x50 && b[1] === 0x4b); // .xlsx (zip)

/** Decode text files as UTF-8, falling back to Windows-1252 (Excel's "CSV" on Windows). */
function decodeText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/**
 * Read a file's bytes into a workbook. Text files (CSV, or an ".xls" that is
 * really HTML/TSV) are decoded here so "£" survives; their values stay as
 * text (raw: true) so SKUs keep leading zeros.
 */
export function readWorkbook(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const opts = { raw: true, cellDates: false };
  if (isBinaryWorkbook(bytes)) return XLSX.read(bytes, { ...opts, type: 'array' });
  return XLSX.read(decodeText(bytes), { ...opts, type: 'string' });
}

/**
 * Text of a cell as the user sees it, without Excel's damage to numeric SKUs:
 * integers keep a zero-padded display ("012345") but never show as "1.23E+11"
 * or with thousands separators.
 */
export function cellText(cell) {
  if (!cell || cell.t === 'z' || cell.v == null) return '';
  if (cell.t === 'n') {
    const v = cell.v;
    if (Number.isInteger(v)) {
      const plain = BigInt(Math.round(v)).toString();
      if (cell.w && /^0+\d+$/.test(cell.w) && cell.w.replace(/^0+/, '') === plain) return cell.w;
      return plain;
    }
    return cell.w && !/e[+-]?\d/i.test(cell.w) ? cell.w : String(v);
  }
  if (cell.t === 'b') return cell.v ? 'TRUE' : 'FALSE';
  if (cell.t === 'e') return cell.w ?? '#ERROR';
  return cell.w != null && cell.t === 'd' ? cell.w : String(cell.v);
}

function isSkuHeader(cell) {
  return cell && cell.t === 's' && String(cell.v).trim().toUpperCase() === SKU_HEADER.toUpperCase();
}

/** Locate the header row: first sheet (in workbook order) with a SKU cell. */
function findHeader(wb) {
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws || !ws['!ref']) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        if (isSkuHeader(ws[XLSX.utils.encode_cell({ r, c })])) return { name, ws, range, headerRow: r };
      }
    }
  }
  return null;
}

/** Trimmed header names; a repeated name gets " (2)", " (3)"… so every column stays addressable by name. */
export function uniqueHeaders(names) {
  const seen = new Map();
  return names.map((raw) => {
    const base = raw.replace(/[ ]/g, ' ').trim();
    if (!base) return '';
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  });
}

/**
 * @returns {{sheetName: string, sheetNames: string[], headerRow: number,
 *   headers: string[], rows: Array<Object>}} rows map header -> {v, text};
 *   `__row` is the 1-based spreadsheet row number. Fully empty rows are skipped.
 */
export function parseWorkbook(wb) {
  const found = findHeader(wb);
  if (!found) {
    throw new Error(`No sheet has a "${SKU_HEADER}" header cell (sheets: ${wb.SheetNames.join(', ') || 'none'}).`);
  }
  const { name, ws, range, headerRow } = found;
  const cols = [];
  for (let c = range.s.c; c <= range.e.c; c++) cols.push(c);

  const headerNames = uniqueHeaders(cols.map((c) => cellText(ws[XLSX.utils.encode_cell({ r: headerRow, c })])));
  const headers = headerNames.filter(Boolean);

  const rows = [];
  for (let r = headerRow + 1; r <= range.e.r; r++) {
    const row = { __row: r + 1 };
    let any = false;
    cols.forEach((c, i) => {
      const h = headerNames[i];
      if (!h) return;
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      const text = cellText(cell);
      if (text.trim() !== '') any = true;
      row[h] = { v: cell?.v ?? null, text };
    });
    if (any) rows.push(row);
  }
  return { sheetName: name, sheetNames: wb.SheetNames.slice(), headerRow: headerRow + 1, headers, rows };
}

export function parseFile(data) {
  return parseWorkbook(readWorkbook(data));
}
