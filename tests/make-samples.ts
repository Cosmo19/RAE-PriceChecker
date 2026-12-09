// Writes a small made-up price list to tests/fixtures/samples/, for trying the
// upload screen by hand:  node tests/make-samples.ts
// (Statuses depend on what the product API returns; the notes below assume Black Diamond products like these.)
import * as fs from 'node:fs';
import * as XLSX from 'xlsx';

XLSX.set_fs(fs);

const dir = new URL('./fixtures/samples/', import.meta.url);
fs.mkdirSync(dir, { recursive: true });

function writeBook(name: string, sheets: Array<[string, XLSX.WorkSheet]>) {
  const wb = XLSX.utils.book_new();
  for (const [sheetName, ws] of sheets) XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, new URL(name, dir).pathname, { bookType: 'biff8' });
}
const PL_HEADERS = ['SKU', 'Description', 'Price (EURCOST)', 'Price (GBPCOST)', 'Price (LANDCOST)', 'Price (LIST)', 'Price (RETAIL)'];
type Price = number | string;
const pl = (sku: string, desc: string, gbp: Price, land: Price, list: Price, retail: Price) => [sku, desc, '', gbp, land, list, retail];
const notes = XLSX.utils.aoa_to_sheet([['Instructions'], ['Fill in the Column headers sheet. Prices ex-VAT, GBP.']]);
const sheet = XLSX.utils.aoa_to_sheet([
  PL_HEADERS,
  pl('012345', 'Camalot C4 #1', 58.24, 62.9, 104, 124.8), // Updated (+12%)
  pl('BD620 0001', 'Rocklock Screwgate', 8.5, 9.18, 17, 20.4), // Unchanged
  pl('123456789012', 'Spot 400 Headlamp', 2.2, 2.38, 44, 52.8), // Updated (decimal slip)
  pl('BD1100', 'Momentum Harness', '--', 32.4, 60, 72), // Unchanged: a blank GBP cost is not a change (Missing price flag, phase 2)
  pl('BD3300', 'New Crag Pack', 25, 27, 50, 60), // New
  pl('BD9001', 'Old Quickdraw', 9.5, 10.26, 19, 22.8), // Re-listed (Discontinued)
  pl('BD8001', 'Legacy Chalk Bag', 6, 6.48, 12, 14.4), // Re-listed (Archived)
  pl('', 'blank row', 1, 1, 1, 1), // Blank SKU
  pl('BD3300', 'New Crag Pack (dup)', 26, 27, 50, 60), // Duplicate, prices differ
]);
writeBook('SS27_price_list.xls', [['Instructions', notes], ['Column headers', sheet]]);
console.log('Wrote samples to', dir.pathname);
