import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PASTED_DIR = 'pasted';
const PASTED_MAX_AGE_MS = 7 * 24 * 3600_000;

function safeName(name: string): string {
  const base = path.basename(name).replace(/[^\p{L}\p{N}._ -]+/gu, '_').trim();
  return base.slice(-120) || 'file';
}

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function newFilePath(root: string, name: string): string {
  const dir = path.join(root, crypto.randomUUID().slice(0, 8));
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, safeName(name));
}

/** Keeps a pasted image until the message it belongs to is sent. */
export function savePastedFile(root: string, name: string, data: Buffer): string {
  const target = newFilePath(path.join(root, PASTED_DIR), name);
  fs.writeFileSync(target, data);
  return target;
}

export function removeOldPastedFiles(root: string): void {
  const pasted = path.join(root, PASTED_DIR);
  if (!fs.existsSync(pasted)) return;
  for (const entry of fs.readdirSync(pasted)) {
    const dir = path.join(pasted, entry);
    try {
      if (Date.now() - fs.statSync(dir).mtimeMs > PASTED_MAX_AGE_MS) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } catch {
      // Try again on the next start.
    }
  }
}

/**
 * Copies files from outside the working directory into the task's own folder,
 * so an agent gets access to that one file and not to the folder it came from.
 */
export function prepareAttachments(taskDir: string, cwd: string, files: readonly string[]): string[] {
  return files.map((file) => {
    const source = path.resolve(file);
    if (!fs.existsSync(source)) throw new Error(`Attached file no longer exists: ${source}`);
    if (isInside(cwd, source) || isInside(taskDir, source) || fs.statSync(source).isDirectory()) {
      return source;
    }
    const target = newFilePath(taskDir, source);
    fs.copyFileSync(source, target);
    return target;
  });
}
