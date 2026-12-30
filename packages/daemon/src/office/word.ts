import path from 'node:path';
import { child, childrenOf, descendant, OfficePackage, parseXml, type XmlNode } from './package.js';

const MAX_PICTURE_BYTES = 20 * 1024 * 1024;
const PICTURES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
};
const POINTS_PER_TWIP = 1 / 20;
const PIXELS_PER_EMU = 1 / 9525;

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Present and not switched off, as in `<w:b/>` but not `<w:b w:val="0"/>`. */
function isOn(props: XmlNode | undefined, name: string): boolean {
  const node = child(props, name);
  return Boolean(node) && !/^(0|false|off|none)$/.test(node!.attrs['val'] ?? '');
}

interface Level {
  format: string;
  text: string;
  start: number;
}

/** The text of a Word document as HTML, with the formatting that carries meaning. No scripts, no links. */
export function readWord(data: Buffer): string {
  const file = new OfficePackage(data);
  const main = [...file.relations('').values()].find((p) => /document\d*\.xml$/i.test(p)) ?? 'word/document.xml';
  const body = child(parseXml(file.xml(main)), 'document', 'body');
  if (!body) throw new Error('This is not a Word file.');
  const relations = file.relations(main);
  const folder = main.slice(0, main.lastIndexOf('/') + 1);

  const headings = new Map<string, number>();
  const styleLists = new Map<string, XmlNode>();
  for (const style of childrenOf(parseXml(file.xml(`${folder}styles.xml`)), 'styles')) {
    const id = style.attrs['styleId'];
    if (style.name !== 'style' || !id) continue;
    const name = child(style, 'name')?.attrs['val'] ?? '';
    const outline = child(style, 'pPr', 'outlineLvl')?.attrs['val'];
    if (/^title$/i.test(name)) headings.set(id, 1);
    else if (outline !== undefined && Number(outline) < 6) headings.set(id, Number(outline) + 1);
    else {
      const level = /^heading ([1-6])$/i.exec(name)?.[1];
      if (level) headings.set(id, Number(level));
    }
    const list = child(style, 'pPr', 'numPr');
    if (list) styleLists.set(id, list);
  }

  const lists = readLists(childrenOf(parseXml(file.xml(`${folder}numbering.xml`)), 'numbering'));
  const counters = new Map<string, number[]>();
  let pictureBytes = 0;

  const marker = (numId: string, depth: number): string => {
    const levels = lists.get(numId);
    const level = levels?.[depth];
    if (!level || level.format === 'none') return '';
    if (level.format === 'bullet') return depth % 2 ? '\u25e6' : '\u2022';
    const counts = counters.get(numId) ?? [];
    counters.set(numId, counts);
    counts.length = depth + 1;
    counts[depth] = (counts[depth] ?? level.start - 1) + 1;
    return level.text.replace(/%(\d)/g, (_, n: string) => {
      const at = Number(n) - 1;
      return formatNumber(counts[at] ?? levels![at]?.start ?? 1, levels![at]?.format ?? 'decimal');
    });
  };

  const picture = (node: XmlNode): string => {
    const target = relations.get(descendant(node, 'blip')?.attrs['embed'] ?? '');
    const type = target && PICTURES[path.extname(target).toLowerCase()];
    const bytes = type ? file.bytes(target) : undefined;
    if (!bytes || pictureBytes + bytes.length > MAX_PICTURE_BYTES) return '';
    pictureBytes += bytes.length;
    const width = Math.round(Number(descendant(node, 'extent')?.attrs['cx']) * PIXELS_PER_EMU);
    return `<img alt="" src="data:${type};base64,${bytes.toString('base64')}"${width > 0 ? ` width="${width}"` : ''}>`;
  };

  const run = (node: XmlNode): string => {
    const props = child(node, 'rPr');
    if (isOn(props, 'vanish')) return '';
    let html = node.children
      .map((c) => {
        if (c.name === 't') return escape(c.text);
        if (c.name === 'tab') return '&emsp;';
        if (c.name === 'br' || c.name === 'cr') return c.attrs['type'] === 'page' ? '' : '<br>';
        if (c.name === 'noBreakHyphen') return '\u2011';
        if (c.name === 'drawing') return picture(c);
        if (c.name === 'AlternateContent') return inline(childrenOf(c, 'Choice'));
        return '';
      })
      .join('');
    if (!html) return '';
    if (isOn(props, 'b')) html = `<b>${html}</b>`;
    if (isOn(props, 'i')) html = `<i>${html}</i>`;
    if (isOn(props, 'u')) html = `<u>${html}</u>`;
    if (isOn(props, 'strike')) html = `<s>${html}</s>`;
    const raised = child(props, 'vertAlign')?.attrs['val'];
    if (raised === 'superscript') html = `<sup>${html}</sup>`;
    if (raised === 'subscript') html = `<sub>${html}</sub>`;
    const color = child(props, 'color')?.attrs['val'] ?? '';
    const marked = isOn(props, 'highlight');
    if (/^[\da-f]{6}$/i.test(color) && color !== '000000') html = `<span style="color:#${color}">${html}</span>`;
    return marked ? `<mark>${html}</mark>` : html;
  };

  const inline = (nodes: readonly XmlNode[]): string =>
    nodes
      .map((node) => {
        if (node.name === 'r') return run(node);
        if (node.name === 'drawing') return picture(node);
        if (node.name === 'hyperlink') return `<u>${inline(node.children)}</u>`;
        if (node.name === 'sdt') return inline(childrenOf(node, 'sdtContent'));
        // What tracked changes took out (`del`) stays out.
        return ['ins', 'smartTag', 'fldSimple'].includes(node.name) ? inline(node.children) : '';
      })
      .join('');

  const paragraph = (node: XmlNode): string => {
    const props = child(node, 'pPr');
    const style = child(props, 'pStyle')?.attrs['val'] ?? '';
    const list = child(props, 'numPr') ?? styleLists.get(style);
    const numId = child(list, 'numId')?.attrs['val'] ?? '0';
    const depth = Math.min(8, Number(child(list, 'ilvl')?.attrs['val'] ?? 0) || 0);
    const align = { center: 'center', right: 'right', end: 'right', both: 'justify' }[child(props, 'jc')?.attrs['val'] ?? ''];
    const indent = Number(child(props, 'ind')?.attrs['left'] ?? 0) * POINTS_PER_TWIP;
    const css = [
      align && `text-align:${align}`,
      numId !== '0' ? `margin-left:${depth * 1.6 + 1.6}em` : indent > 0 && `margin-left:${indent}pt`,
    ].filter(Boolean);
    const sign = numId === '0' ? '' : marker(numId, depth);
    const text = inline(node.children);
    const tag = headings.has(style) ? `h${headings.get(style)}` : 'p';
    const className = sign ? ' class="item"' : '';
    return `<${tag}${className}${css.length > 0 ? ` style="${css.join(';')}"` : ''}>${
      sign ? `<span class="sign">${escape(sign)}</span>` : ''
    }${text || '<br>'}</${tag}>`;
  };

  const table = (node: XmlNode): string => {
    const rows = node.children
      .filter((c) => c.name === 'tr')
      .map((row) => {
        const cells = row.children
          .filter((c) => c.name === 'tc')
          .map((cell) => {
            const span = Number(child(cell, 'tcPr', 'gridSpan')?.attrs['val'] ?? 1);
            const fill = child(cell, 'tcPr', 'shd')?.attrs['fill'] ?? '';
            return `<td${span > 1 ? ` colspan="${span}"` : ''}${
              /^[\da-f]{6}$/i.test(fill) ? ` style="background:#${fill}"` : ''
            }>${blocks(cell.children)}</td>`;
          });
        return `<tr>${cells.join('')}</tr>`;
      });
    return `<table>${rows.join('')}</table>`;
  };

  const blocks = (nodes: readonly XmlNode[]): string =>
    nodes
      .map((node) => {
        if (node.name === 'p') return paragraph(node);
        if (node.name === 'tbl') return table(node);
        if (node.name === 'sdt') return blocks(childrenOf(node, 'sdtContent'));
        return '';
      })
      .join('');

  return blocks(body.children);
}

function readLists(nodes: readonly XmlNode[]): Map<string, Level[]> {
  const shared = new Map<string, Level[]>();
  const lists = new Map<string, Level[]>();
  for (const node of nodes) {
    if (node.name === 'abstractNum') {
      const levels: Level[] = [];
      for (const level of node.children.filter((c) => c.name === 'lvl')) {
        levels[Number(level.attrs['ilvl'])] = {
          format: child(level, 'numFmt')?.attrs['val'] ?? 'decimal',
          text: child(level, 'lvlText')?.attrs['val'] ?? '',
          start: Number(child(level, 'start')?.attrs['val'] ?? 1),
        };
      }
      shared.set(node.attrs['abstractNumId'] ?? '', levels);
    } else if (node.name === 'num') {
      const levels = shared.get(child(node, 'abstractNumId')?.attrs['val'] ?? '');
      if (levels) lists.set(node.attrs['numId'] ?? '', levels);
    }
  }
  return lists;
}

function formatNumber(value: number, format: string): string {
  if (format.endsWith('Letter')) {
    const letter = String.fromCharCode(97 + ((value - 1) % 26)).repeat(Math.ceil(value / 26));
    return format.startsWith('upper') ? letter.toUpperCase() : letter;
  }
  if (format.endsWith('Roman')) {
    const parts: [number, string][] = [
      [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'],
      [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
    ];
    let rest = value;
    let roman = '';
    for (const [size, sign] of parts) {
      while (rest >= size) {
        roman += sign;
        rest -= size;
      }
    }
    return format.startsWith('upper') ? roman.toUpperCase() : roman;
  }
  return String(value);
}
