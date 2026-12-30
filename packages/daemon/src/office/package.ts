import zlib from 'node:zlib';

/** Word and Excel files are ZIP archives of XML. This reads as much of both as they need. */

const MAX_ENTRY_BYTES = 40 * 1024 * 1024;

export class OfficePackage {
  private readonly entries = new Map<string, { method: number; start: number; size: number }>();

  constructor(private readonly data: Buffer) {
    const end = data.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
    if (end < 0) throw new Error('This is not a Word or Excel file.');
    let at = data.readUInt32LE(end + 16);
    for (let n = data.readUInt16LE(end + 10); n > 0; n -= 1) {
      if (data.readUInt32LE(at) !== 0x02014b50) throw new Error('The file is damaged.');
      const nameLength = data.readUInt16LE(at + 28);
      const name = data.toString('utf8', at + 46, at + 46 + nameLength);
      this.entries.set(name.toLowerCase(), {
        method: data.readUInt16LE(at + 10),
        size: data.readUInt32LE(at + 20),
        start: data.readUInt32LE(at + 42),
      });
      at += 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
    }
  }

  bytes(name: string): Buffer | undefined {
    const entry = this.entries.get(name.replace(/^\//, '').toLowerCase());
    if (!entry) return undefined;
    const { data } = this;
    const from = entry.start + 30 + data.readUInt16LE(entry.start + 26) + data.readUInt16LE(entry.start + 28);
    const raw = data.subarray(from, from + entry.size);
    // The limit keeps a small file from growing into gigabytes.
    return entry.method === 0 ? raw : zlib.inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES });
  }

  /** Text of an XML part. Prefixes of element names are dropped: `w:p` becomes `p`. */
  xml(name: string): string {
    return (this.bytes(name)?.toString('utf8') ?? '').replace(/<(\/?)[\w-]+:/g, '<$1');
  }

  /** Targets of a part's relations by their id, as full names. */
  relations(part: string): Map<string, string> {
    const slash = part.lastIndexOf('/') + 1;
    const found = new Map<string, string>();
    for (const rel of childrenOf(parseXml(this.xml(`${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`)), 'Relationships')) {
      const target = rel.attrs['Target'] ?? '';
      if (rel.attrs['TargetMode'] === 'External') continue;
      const url = new URL(target, `file:///${part}`);
      found.set(rel.attrs['Id'] ?? '', decodeURIComponent(url.pathname).slice(1));
    }
    return found;
  }
}

export interface XmlNode {
  name: string;
  /** Without the prefix. */
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function decodeXml(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    if (name) return NAMED[name as string] ?? (all as string);
    const code = dec ? Number(dec) : parseInt(hex as string, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

export function readAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const [, name, a, b] of source.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs[name!] = decodeXml(a ?? b ?? '');
  }
  return attrs;
}

export function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: '', attrs: {}, children: [], text: '' };
  const open = [root];
  const pattern = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/([^>\s]+)\s*>|<([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g;
  for (const [, cdata, closed, name, rest, text] of source.matchAll(pattern)) {
    const parent = open.at(-1)!;
    if (text !== undefined) parent.text += decodeXml(text);
    else if (cdata !== undefined) parent.text += cdata;
    else if (closed) {
      if (open.length > 1) open.pop();
    } else if (name) {
      const node: XmlNode = { name, attrs: readAttrs(rest ?? ''), children: [], text: '' };
      parent.children.push(node);
      if (!rest?.trimEnd().endsWith('/')) open.push(node);
    }
  }
  return root;
}

export function child(node: XmlNode | undefined, ...names: string[]): XmlNode | undefined {
  let at = node;
  for (const name of names) at = at?.children.find((c) => c.name === name);
  return at;
}

export function childrenOf(node: XmlNode | undefined, ...names: string[]): XmlNode[] {
  return child(node, ...names)?.children ?? [];
}

export function descendant(node: XmlNode, name: string): XmlNode | undefined {
  for (const c of node.children) {
    const found = c.name === name ? c : descendant(c, name);
    if (found) return found;
  }
  return undefined;
}
