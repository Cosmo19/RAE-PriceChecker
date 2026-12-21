// Export a list of SKUs: one column headed "SKU", one row per SKU, as CSV or Excel.

import * as XLSX from 'xlsx';

export type ExportFormat = 'csv' | 'xlsx';

/** CSV text: "SKU" then one SKU per line, quoted where needed. */
export function skusToCsv(skus: readonly string[]): string {
  const cell = (v: string) => (/[",\r\n]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v);
  return ['SKU', ...skus.map(cell)].join('\r\n') + '\r\n';
}

/** A file name safe for downloads, e.g. "skus-beal-petzl-2026-12-21". */
export function exportName(scope: string, date = new Date()): string {
  const slug = scope.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return ['skus', slug, day].filter(Boolean).join('-');
}

/** Start a download of the SKUs. Excel keeps every SKU as text, so leading zeros survive. */
export function downloadSkus(skus: readonly string[], format: ExportFormat, baseName: string): void {
  if (format === 'xlsx') {
    const ws = XLSX.utils.aoa_to_sheet([['SKU'], ...skus.map((s) => [s])]);
    ws['!cols'] = [{ wch: Math.min(40, Math.max(6, ...skus.map((s) => s.length))) }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'SKUs');
    XLSX.writeFile(wb, `${baseName}.xlsx`, { compression: true });
    return;
  }
  // A byte-order mark so Excel reads the CSV as UTF-8.
  const blob = new Blob(['\uFEFF', skusToCsv(skus)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${baseName}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
