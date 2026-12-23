import { describe, it, expect } from 'vitest';
import { fixText } from '../src/lib/fixText';
import { normaliseRows } from '../src/lib/normalise';

describe('fixText', () => {
  it.each([
    ['Shoe (7Â½)', 'Shoe (7½)'],
    ['Shoe (7Ã‚Â½)', 'Shoe (7½)'], // garbled twice
    ['BÃ©al 10Â°', 'Béal 10°'],
    ['Women\u00e2\u20ac\u2122s \u00e2\u20ac\u201c Blue\u00e2\u201e\u00a2', 'Women’s – Blue™'],
    ['Rope\u00c2\u00a060m', 'Rope\u00a060m'],
    ['Rope Â 60mÂ', 'Rope  60m'],
  ])('%j -> %j', (bad, good) => expect(fixText(bad)).toBe(good));

  it.each(['Shoe (7½)', 'Béal É® Ünit', 'Âge Château pâté', 'SÃO', 'Rope 60m', ''])('leaves %j alone', (s) => expect(fixText(s)).toBe(s));

  it('is applied to product names, not to SKUs', () => {
    const { records } = normaliseRows({ rows: [{ s: 'AÂ½', n: 'Shoe (7Â½)' }] as any }, { sku: 's', itemName: 'n' });
    const rec = [...records.values()][0]!;
    expect(rec.fields.itemName).toBe('Shoe (7½)');
    expect(rec.sku).toBe('AÂ½');
  });
});
