import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readCsv, readExcel } from '../src/office/sheets.js';
import { readWord } from '../src/office/word.js';

const fixture = (name: string) => fs.readFileSync(path.join(import.meta.dirname, 'fixtures', name));

describe('Word and Excel files', () => {
  it('turns a Word document into safe HTML', () => {
    const html = readWord(fixture('report.docx'));
    expect(html).toContain('<h1>Proje raporu</h1>');
    expect(html).toContain('Düz, <b>kalın</b> ve <i>değil</i> &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('SILINDI');
    expect([...html.matchAll(/class="sign">([^<]*)/g)].map((m) => m[1])).toEqual(['1.', '1.a)', '2.', '\u2022']);
    expect(html).toContain('<td colspan="2" style="background:#DDEEFF"><p>Geniş</p></td>');
    expect(html).toMatch(/<img alt="" src="data:image\/png;base64,[^"]+" width="200">/);
  });

  it('reads cells of an Excel file the way Excel shows them', () => {
    const [first, second, ...rest] = readExcel(fixture('budget.xlsx'));
    expect(rest).toEqual([]);
    expect(first).toEqual({
      name: 'Bütçe',
      isCut: false,
      rows: [
        ['Kalem', 'Tutar', 'Tarih', 'Oran', 'Not'],
        ['Çay & şeker', '1234.5', '2026-12-30', '12.5%', expect.stringContaining('uzun') as string],
        ['Toplam', '0.3', '2026-01-02 13:45', 'TRUE'],
        [],
        [],
        ['', '', '', '', '', 'far'],
      ],
    });
    expect(second).toMatchObject({ name: 'Second', isCut: true });
    expect(second?.rows).toHaveLength(2000);
    expect(second?.rows.at(-1)).toEqual(['1999', 'row 1999']);
  });

  it('reads CSV with quotes and finds the separator', () => {
    expect(readCsv('Name;Text\r\n"A; b";"say ""hi""\nnew line"\r\nPlain;3\r\n')).toEqual({
      name: '',
      isCut: false,
      rows: [['Name', 'Text'], ['A; b', 'say "hi"\nnew line'], ['Plain', '3']],
    });
    expect(readCsv('a,b\n'.repeat(3000))).toMatchObject({ isCut: true });
  });

  it('refuses other files', () => {
    expect(() => readWord(Buffer.from('hello'))).toThrow();
    expect(() => readWord(fixture('budget.xlsx'))).toThrow('not a Word file');
    expect(() => readExcel(fixture('report.docx'))).toThrow('not an Excel file');
  });
});
