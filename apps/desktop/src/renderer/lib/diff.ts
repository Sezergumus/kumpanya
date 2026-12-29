export type DiffLineKind = 'context' | 'add' | 'del' | 'meta';

export interface ParsedDiffLine {
  id: string;
  kind: DiffLineKind;
  oldNum: number | null;
  newNum: number | null;
  content: string;
}

export interface ParsedDiffHunk {
  header: string;
  oldStart: number;
  newStart: number;
  lines: ParsedDiffLine[];
}

export interface ParsedDiffFile {
  path: string;
  oldPath?: string;
  hunks: ParsedDiffHunk[];
  binary: boolean;
}

export interface SplitDiffRow {
  id: string;
  left: ParsedDiffLine | null;
  right: ParsedDiffLine | null;
}

function stripDiffPrefix(raw: string): string {
  const unquoted = raw.replace(/^"(.*)"$/, '$1');
  if (unquoted.startsWith('a/') || unquoted.startsWith('b/')) {
    return unquoted.slice(2);
  }
  return unquoted;
}

export function parseUnifiedPatch(patch: string): ParsedDiffFile[] {
  if (!patch.trim()) return [];
  const lines = patch.replace(/\r\n/g, '\n').split('\n');
  const files: ParsedDiffFile[] = [];

  let currentFile: ParsedDiffFile | null = null;
  let currentHunk: ParsedDiffHunk | null = null;
  let oldLine = 0;
  let newLine = 0;
  let lineIdx = 0;

  const flushHunk = () => {
    if (currentFile && currentHunk) {
      currentFile.hunks.push(currentHunk);
      currentHunk = null;
    }
  };

  const flushFile = () => {
    flushHunk();
    if (currentFile) {
      files.push(currentFile);
      currentFile = null;
    }
  };

  for (const raw of lines) {
    if (raw.startsWith('diff --git ')) {
      flushFile();
      const match = /^diff --git ("?a\/.+?"?|a\/\S+) ("?b\/.+?"?|b\/\S+)$/.exec(raw);
      const oldPath = match?.[1] ? stripDiffPrefix(match[1]) : undefined;
      const newPath = match?.[2] ? stripDiffPrefix(match[2]) : 'unknown';
      currentFile = {
        path: newPath,
        oldPath: oldPath && oldPath !== newPath ? oldPath : undefined,
        hunks: [],
        binary: false,
      };
      continue;
    }

    if (!currentFile) {
      continue;
    }

    if (raw.startsWith('Binary files ') || raw.startsWith('GIT binary patch')) {
      currentFile.binary = true;
      continue;
    }

    if (raw.startsWith('--- ') && !currentHunk) {
      const target = raw.slice(4).trim();
      if (target !== '/dev/null') {
        const cleaned = stripDiffPrefix(target);
        if (cleaned !== currentFile.path) {
          currentFile.oldPath = cleaned;
        }
      }
      continue;
    }

    if (raw.startsWith('+++ ') && !currentHunk) {
      const target = raw.slice(4).trim();
      if (target !== '/dev/null') {
        currentFile.path = stripDiffPrefix(target);
      }
      continue;
    }

    if (raw.startsWith('@@ ')) {
      flushHunk();
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(raw);
      oldLine = match?.[1] ? Number.parseInt(match[1], 10) : 1;
      newLine = match?.[2] ? Number.parseInt(match[2], 10) : 1;
      currentHunk = {
        header: raw,
        oldStart: oldLine,
        newStart: newLine,
        lines: [],
      };
      continue;
    }

    if (!currentHunk) {
      continue;
    }

    lineIdx += 1;
    if (raw.startsWith('+')) {
      currentHunk.lines.push({
        id: `${currentFile.path}:${lineIdx}`,
        kind: 'add',
        oldNum: null,
        newNum: newLine,
        content: raw.slice(1),
      });
      newLine += 1;
    } else if (raw.startsWith('-')) {
      currentHunk.lines.push({
        id: `${currentFile.path}:${lineIdx}`,
        kind: 'del',
        oldNum: oldLine,
        newNum: null,
        content: raw.slice(1),
      });
      oldLine += 1;
    } else if (raw.startsWith(' ')) {
      currentHunk.lines.push({
        id: `${currentFile.path}:${lineIdx}`,
        kind: 'context',
        oldNum: oldLine,
        newNum: newLine,
        content: raw.slice(1),
      });
      oldLine += 1;
      newLine += 1;
    } else if (raw.startsWith('\\')) {
      currentHunk.lines.push({
        id: `${currentFile.path}:${lineIdx}`,
        kind: 'meta',
        oldNum: null,
        newNum: null,
        content: raw,
      });
    }
  }

  flushFile();
  return files;
}

export function buildSplitRows(lines: ParsedDiffLine[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line) break;

    if (line.kind === 'context' || line.kind === 'meta') {
      rows.push({ id: `s_${line.id}`, left: line, right: line });
      i += 1;
      continue;
    }

    if (line.kind === 'del') {
      const dels: ParsedDiffLine[] = [];
      while (i < lines.length && lines[i]?.kind === 'del') {
        const d = lines[i];
        if (d) dels.push(d);
        i += 1;
      }
      const adds: ParsedDiffLine[] = [];
      while (i < lines.length && lines[i]?.kind === 'add') {
        const a = lines[i];
        if (a) adds.push(a);
        i += 1;
      }
      const count = Math.max(dels.length, adds.length);
      for (let j = 0; j < count; j += 1) {
        const left = dels[j] ?? null;
        const right = adds[j] ?? null;
        rows.push({
          id: `s_${left?.id ?? ''}_${right?.id ?? ''}_${j}`,
          left,
          right,
        });
      }
      continue;
    }

    if (line.kind === 'add') {
      rows.push({ id: `s_${line.id}`, left: null, right: line });
      i += 1;
      continue;
    }

    i += 1;
  }

  return rows;
}

export function splitFilePath(fullPath: string): { dir: string; name: string } {
  const normalized = fullPath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  if (idx === -1) {
    return { dir: '', name: normalized };
  }
  return {
    dir: normalized.slice(0, idx),
    name: normalized.slice(idx + 1),
  };
}
