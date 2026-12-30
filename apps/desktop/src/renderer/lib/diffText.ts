export interface DiffRow {
  kind: 'added' | 'removed' | 'same' | 'gap';
  text: string;
  /** Line in the new file, or in the old one for a removed line. */
  number?: number;
}

export interface DiffText {
  file?: string;
  added: number;
  removed: number;
  rows: DiffRow[];
}

const HUNK_RE = /^@@+ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
const HEAD_RE = /^(diff --git|index |new file|deleted file|similarity|rename |old mode|new mode|--- |\+\+\+ )/;

/** Reads a diff from a message. Null when it covers several files, which is shown as it is. */
export function readDiff(code: string): DiffText | null {
  const lines = code.split('\n');
  if (lines.filter((line) => line.startsWith('+++ ')).length > 1) return null;
  if (lines.filter((line) => line.startsWith('diff --git')).length > 1) return null;

  const result: DiffText = { added: 0, removed: 0, rows: [] };
  let inHunk = false;
  let before = 0;
  let after = 0;
  for (const line of lines) {
    const hunk = HUNK_RE.exec(line);
    if (hunk || line.startsWith('@@')) {
      if (result.rows.length > 0) result.rows.push({ kind: 'gap', text: '' });
      before = Number(hunk?.[1] ?? 0);
      after = Number(hunk?.[2] ?? 0);
      inHunk = true;
      continue;
    }
    if (!inHunk && HEAD_RE.test(line)) {
      const name = /^(?:\+\+\+|---) (?:[ab]\/)?([^\t]+)/.exec(line)?.[1];
      // The new name comes second. A deleted file only has the old one.
      if (name && name !== '/dev/null') result.file = name;
      continue;
    }
    if (line.startsWith('\\ No newline')) continue;
    const mark = line[0];
    const kind = mark === '+' ? 'added' : mark === '-' ? 'removed' : 'same';
    const number = kind === 'removed' ? before : after;
    if (kind !== 'added' && before) before += 1;
    if (kind !== 'removed' && after) after += 1;
    if (kind !== 'same') result[kind] += 1;
    result.rows.push({
      kind,
      text: kind === 'same' ? line.replace(/^ /, '') : line.slice(1),
      number: number || undefined,
    });
  }
  return result;
}
