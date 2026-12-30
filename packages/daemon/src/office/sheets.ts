import type { Sheet } from '@kumpanya/protocol';
import { childrenOf, decodeXml, OfficePackage, parseXml, readAttrs, type XmlNode } from './package.js';

const MAX_ROWS = 2000;
const MAX_COLUMNS = 100;
const MAX_SHEETS = 30;
const DAY_MS = 86_400_000;

type Look = 'date' | 'time' | 'dateTime' | 'percent' | 'plain';

/** The sheets of an Excel file as the texts in their cells. */
export function readExcel(data: Buffer): Sheet[] {
  const file = new OfficePackage(data);
  const main = [...file.relations('').values()].find((p) => /workbook\d*\.xml$/i.test(p)) ?? 'xl/workbook.xml';
  const workbook = parseXml(file.xml(main)).children.find((c) => c.name === 'workbook');
  if (!workbook) throw new Error('This is not an Excel file.');
  const relations = file.relations(main);
  const folder = main.slice(0, main.lastIndexOf('/') + 1);
  const shared = [...file.xml(`${folder}sharedStrings.xml`).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(
    (m) => textOf(m[1] ?? ''),
  );
  const looks = readLooks(childrenOf(parseXml(file.xml(`${folder}styles.xml`)), 'styleSheet'));
  const from1904 = /^(1|true)$/.test(
    workbook.children.find((c) => c.name === 'workbookPr')?.attrs['date1904'] ?? '',
  );

  return childrenOf(workbook, 'sheets')
    .filter((s) => !s.attrs['state'] || s.attrs['state'] === 'visible')
    .slice(0, MAX_SHEETS)
    .map((sheet) => {
      const rows: string[][] = [];
      const xml = file.xml(relations.get(sheet.attrs['id'] ?? '') ?? '');
      let isCut = false;
      for (const row of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
        const at = Number(readAttrs(row[1]!)['r'] ?? rows.length + 1) - 1;
        if (at >= MAX_ROWS) {
          isCut = true;
          break;
        }
        while (rows.length < at) rows.push([]);
        const cells: string[] = [];
        for (const cell of (row[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const attrs = readAttrs(cell[1]!);
          const column = attrs['r'] ? columnOf(attrs['r']) : cells.length;
          if (column >= MAX_COLUMNS) {
            isCut = true;
            break;
          }
          while (cells.length < column) cells.push('');
          cells[column] = readCell(cell[2] ?? '', attrs, shared, looks, from1904);
        }
        rows[at] = cells;
      }
      return { name: sheet.attrs['name'] ?? '', rows: withoutEmptyEnd(rows), isCut };
    });
}

function readCell(
  body: string,
  attrs: Record<string, string>,
  shared: readonly string[],
  looks: readonly Look[],
  from1904: boolean,
): string {
  if (attrs['t'] === 'inlineStr') return textOf(body);
  const value = decodeXml(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '');
  if (attrs['t'] === 's') return shared[Number(value)] ?? '';
  if (attrs['t'] === 'b') return value === '1' ? 'TRUE' : 'FALSE';
  const number = Number(value);
  if (attrs['t'] === 'str' || attrs['t'] === 'e' || value === '' || !Number.isFinite(number)) return value;
  const look = looks[Number(attrs['s'] ?? 0)] ?? 'plain';
  if (look === 'plain') return String(Number(number.toPrecision(12)));
  if (look === 'percent') return `${Number((number * 100).toPrecision(6))}%`;
  const days = number + (from1904 ? 1462 : 0);
  // Excel counts a 29 February 1900 that never was.
  const date = new Date(Math.round((days - (days < 60 ? 25568 : 25569)) * DAY_MS));
  if (Number.isNaN(date.getTime())) return value;
  const iso = date.toISOString();
  if (look === 'time') return iso.slice(11, 19);
  return look === 'date' ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

function readLooks(nodes: readonly XmlNode[]): Look[] {
  const list = (name: string) => nodes.find((n) => n.name === name)?.children ?? [];
  const codes = new Map(list('numFmts').map((n) => [Number(n.attrs['numFmtId']), n.attrs['formatCode'] ?? '']));
  return list('cellXfs').map((xf) => {
    const id = Number(xf.attrs['numFmtId'] ?? 0);
    if (id === 9 || id === 10) return 'percent';
    if (id >= 14 && id <= 17) return 'date';
    if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) return 'time';
    if (id === 22) return 'dateTime';
    // Quoted text, colors and locales in a format are no fields of a date.
    const code = (codes.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '').toLowerCase();
    if (code.includes('%')) return 'percent';
    const hasDay = /[yd]/.test(code);
    const hasTime = /[hs]/.test(code);
    return hasDay && hasTime ? 'dateTime' : hasDay ? 'date' : hasTime ? 'time' : 'plain';
  });
}

/** Text in all runs, without the reading aids of East Asian scripts. */
function textOf(xml: string): string {
  return [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)]
    .map((m) => decodeXml(m[1] ?? ''))
    .join('');
}

function columnOf(reference: string): number {
  let column = 0;
  for (const letter of /^[A-Z]*/.exec(reference)![0]) column = column * 26 + letter.charCodeAt(0) - 64;
  return Math.max(0, column - 1);
}

function withoutEmptyEnd(rows: string[][]): string[][] {
  return rows.slice(0, rows.findLastIndex((row) => row.some(Boolean)) + 1);
}

/** Comma, semicolon or tab: whichever the first line has most of. */
export function readCsv(text: string): Sheet {
  const source = text.replace(/^\ufeff/, '');
  const first = source.slice(0, source.search(/\r?\n|$/)).replace(/"[^"]*"/g, '');
  const count = (sign: string) => first.split(sign).length;
  const separator = [',', ';', '\t'].reduce((best, sign) => (count(sign) > count(best) ? sign : best));
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  let isCut = false;
  const endCell = () => {
    if (rows.at(-1)!.length < MAX_COLUMNS) rows.at(-1)!.push(cell);
    else isCut = true;
    cell = '';
  };
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (source[i + 1] === '"') cell += source[(i += 1)];
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === separator) endCell();
    else if (c === '\n') {
      endCell();
      if (rows.length === MAX_ROWS) {
        isCut = i < source.length - 1;
        return { name: '', rows: withoutEmptyEnd(rows), isCut };
      }
      rows.push([]);
    } else if (c !== '\r') cell += c;
  }
  endCell();
  return { name: '', rows: withoutEmptyEnd(rows), isCut };
}
