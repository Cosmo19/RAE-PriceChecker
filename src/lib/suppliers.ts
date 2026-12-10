// The supplier list for the Suppliers dropdown. It is read from src/lib/suppliers.csv
// (one column, "company_name"), which is kept out of git because it names people as
// well as companies. Without that file the names are gathered from the product API.

/** Supplier names from a one-column CSV: header skipped, quotes removed, blanks and repeats dropped, sorted. */
export function parseSupplierCsv(text: string): string[] {
  const names = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .map((line) => (line.startsWith('"') && line.endsWith('"') && line.length > 1 ? line.slice(1, -1).replace(/""/g, '"') : line).trim())
    .filter((name, i) => name && !(i === 0 && /^company_name$/i.test(name)));
  return [...new Set(names)].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

// import.meta.glob finds nothing (rather than failing the build) when the file is absent.
const files = import.meta.glob<string>('./suppliers.csv', { eager: true, query: '?raw', import: 'default' });
const csv = Object.values(files)[0];

/** The bundled supplier list, or null when there is no suppliers.csv. */
export const BUNDLED_SUPPLIERS: string[] | null = csv ? parseSupplierCsv(csv) : null;
