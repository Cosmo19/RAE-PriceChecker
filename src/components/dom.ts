// Small DOM helpers shared by the components.

/** Element by id; throws if the page is missing it, so a typo fails loudly. */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id} in index.html`);
  return el as T;
}

/** Escape text for use inside HTML (content or attribute values). */
export const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Number with thousands separators, en-GB. */
export const nf = (n: number): string => n.toLocaleString('en-GB');
