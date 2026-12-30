import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { isArtifactPath, type FileContent } from '@kumpanya/protocol';
import { runGit } from './git/worktree.js';

const MAX_FILES = 30_000;
/** For folders outside Git, which nobody told us what to skip in. */
const MAX_WALK_FILES = 5000;
const MAX_WALK_DEPTH = 6;
const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_REFERENCES = 20;
const IMAGE_RE = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;

/** Every file Git knows or would add, relative to the folder and with forward slashes. */
export async function listFiles(cwd: string): Promise<string[]> {
  const split = (out: string) => out.split('\0').filter(Boolean);
  try {
    const [all, deleted] = await Promise.all([
      runGit(['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd }),
      runGit(['ls-files', '-z', '--deleted'], { cwd }),
    ]);
    const gone = new Set(split(deleted.stdout));
    return [...new Set(split(all.stdout))].filter((f) => !gone.has(f)).slice(0, MAX_FILES);
  } catch {
    return walk(cwd);
  }
}

async function walk(root: string): Promise<string[]> {
  const found: string[] = [];
  const visit = async (dir: string, depth: number): Promise<void> => {
    const entries = await fsp.readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (found.length >= MAX_WALK_FILES) return;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isFile()) found.push(rel);
      else if (entry.isDirectory() && depth < MAX_WALK_DEPTH) await visit(rel, depth + 1);
    }
  };
  await visit('', 0);
  return found;
}

/** The real path of a file, or null when it is missing or a link leads out of the folder. */
function locate(root: string, file: string): string | null {
  try {
    const realRoot = fs.realpathSync(root);
    const real = fs.realpathSync(path.resolve(realRoot, file));
    const rel = path.relative(realRoot, real);
    if (!rel || rel.split(path.sep)[0] === '..' || path.isAbsolute(rel)) return null;
    return fs.statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
}

/** Reads a file from the first of these folders that has it. */
export async function readFileIn(
  roots: readonly string[],
  file: string,
  knownVersion?: number,
): Promise<FileContent | null> {
  for (const root of roots) {
    const real = locate(root, file);
    if (!real) continue;
    const { size, mtimeMs } = await fsp.stat(real);
    if (mtimeMs === knownVersion) return null;
    const base = { path: file, root, absolutePath: path.resolve(root, file), size, version: mtimeMs };
    const isSvg = /\.svg$/i.test(file);
    if (IMAGE_RE.test(file) && !isSvg) return { ...base, kind: 'image' };

    const handle = await fsp.open(real);
    try {
      const buffer = Buffer.alloc(Math.min(size, MAX_TEXT_BYTES));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const data = buffer.subarray(0, bytesRead);
      if (data.subarray(0, 8000).includes(0)) return { ...base, kind: 'binary' };
      return {
        ...base,
        kind: isSvg ? 'image' : 'text',
        text: data.toString('utf8'),
        truncated: size > MAX_TEXT_BYTES,
      };
    } finally {
      await handle.close();
    }
  }
  throw new Error(`${file} does not exist any more.`);
}

/** Documents, pages and pictures in a folder: what may become an artifact. */
export async function listDocuments(cwd: string): Promise<Set<string>> {
  return new Set((await listFiles(cwd)).filter(isArtifactPath));
}

/** Files the user pointed to with `@path` or `@"path with spaces"`. */
export function extractFileMentions(prompt: string, cwd: string): string[] {
  const found = new Set<string>();
  for (const match of prompt.matchAll(/(?:^|\s)@(?:"([^"\n]+)"|([^\s"]+))/g)) {
    const raw = match[1] ?? match[2]!;
    // A sentence may go on right after the name.
    const file = [raw, raw.replace(/[.,!?;:)]+$/, '')].find((name) => locate(cwd, name));
    if (file) found.add(file);
    if (found.size >= MAX_REFERENCES) break;
  }
  return [...found];
}
