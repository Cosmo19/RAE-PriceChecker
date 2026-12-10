import { describe, it, expect } from 'vitest';
import { parseSupplierCsv } from '../src/lib/suppliers';

describe('parseSupplierCsv', () => {
  it('reads one name per line: header skipped, quotes removed, blanks and repeats dropped, sorted', () => {
    const csv = 'company_name\r\nPetzl\r\n"ACME TRADING CO., LIMITED"\r\nbeal SAS\r\n\r\nPetzl\r\n"Say ""Hi"" Ltd"\r\n';
    expect(parseSupplierCsv(csv)).toEqual(['ACME TRADING CO., LIMITED', 'beal SAS', 'Petzl', 'Say "Hi" Ltd']);
  });

  it('keeps a first line that is not the header', () => {
    expect(parseSupplierCsv('Petzl\nDMM')).toEqual(['DMM', 'Petzl']);
  });
});
