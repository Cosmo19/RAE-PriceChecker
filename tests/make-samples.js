// Writes a small made-up file set to tests/fixtures/samples/ that hits every
// status, for trying the tool by hand:  node tests/make-samples.js
import * as fs from 'node:fs';
import * as XLSX from 'xlsx';

XLSX.set_fs(fs);

const dir = new URL('./fixtures/samples/', import.meta.url);
fs.mkdirSync(dir, { recursive: true });

const BP_HEADERS = ['Product ID', 'SKU', 'Item name', 'Brand', 'Product type', 'Length', 'Volume', 'On hand',
  'GBP Cost', 'Landed GBP Cost', 'List Price', 'Retail price', 'Length', 'Volume'];
const bp = (id, sku, name, gbp, onHand = 5) =>
  [id, sku, name, 'Black Diamond', 'Hardware', 10, 1, onHand, gbp, +(gbp * 1.08).toFixed(2), +(gbp * 2).toFixed(2), +(gbp * 2.4).toFixed(2), 10, 1];

const live = [
  bp(101, '012345', 'Camalot C4 #1', 52.0),
  bp(102, 'BD620 0001', 'Rocklock Screwgate', 8.5),
  bp(103, 'BD620 0001 X10', 'Rocklock Screwgate 10-pack', 80.0),
  bp(104, '123456789012', 'Spot 400 Headlamp', 22.0),
  bp(105, 'BD1100', 'Momentum Harness', 30.0),
  bp(106, 'BD2200', 'Vision Helmet', 60.0),
];
const discontinued = [bp(201, 'BD9001', 'Old Quickdraw', 9.0, 0), bp(202, 'BD9002', 'Old Belay Device', 12.0, 0)];
const archived = [bp(301, 'BD8001', 'Legacy Chalk Bag', 6.0, 0), bp(302, 'BD8002', 'Legacy Rope Bag', 11.0, 0)];

function writeBook(name, sheets) {
  const wb = XLSX.utils.book_new();
  for (const [sheetName, ws] of sheets) XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, new URL(name, dir).pathname, { bookType: 'biff8' });
}
const writeBp = (name, rows) => writeBook(name, [['Products', XLSX.utils.aoa_to_sheet([BP_HEADERS, ...rows])]]);

writeBp('brightpearl_live_and_discontinued.xls', [...live, ...discontinued]);
writeBp('brightpearl_live.xls', live);
writeBp('brightpearl_archived.xls', archived);

const PL_HEADERS = ['SKU', 'Description', 'Price (EURCOST)', 'Price (GBPCOST)', 'Price (LANDCOST)', 'Price (LIST)', 'Price (RETAIL)'];
const pl = (sku, desc, gbp, land, list, retail) => [sku, desc, '', gbp, land, list, retail];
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
