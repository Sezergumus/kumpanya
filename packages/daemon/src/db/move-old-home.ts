import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getKumpanyaHome } from './store.js';

/** The app was called Pergel until 2026-12-30. */
const OLD_HOME = path.join(os.homedir(), '.pergel');

/**
 * Moves the data folder of the old app name. Safe to run at every start, also after a move that
 * stopped halfway.
 */
export function moveOldHome(oldHome = OLD_HOME, home = getKumpanyaHome()): void {
  if (fs.existsSync(oldHome) && !fs.existsSync(home)) {
    try {
      fs.renameSync(oldHome, home);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Could not move ${oldHome} to ${home}. Close Pergel and every program that uses this folder, then start again. (${reason})`,
      );
    }
  }

  const dbPath = path.join(home, 'state.db');
  if (!fs.existsSync(dbPath)) return;
  const db = new DatabaseSync(dbPath);
  try {
    const hasTasks = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'tasks'").get();
    if (!hasTasks) return;
    const prefix = oldHome + path.sep;
    const rows = db
      .prepare('SELECT id, worktree_path AS dir FROM tasks WHERE substr(worktree_path, 1, ?) = ?')
      .all(prefix.length, prefix) as unknown as Array<{ id: string; dir: string }>;
    const update = db.prepare('UPDATE tasks SET worktree_path = ? WHERE id = ?');
    for (const { id, dir } of rows) {
      const moved = path.join(home, dir.slice(prefix.length));
      if (fs.existsSync(path.join(moved, '.git'))) {
        try {
          // The repository still points to the old folder of this worktree.
          execFileSync('git', ['-C', moved, 'worktree', 'repair'], { stdio: 'ignore', windowsHide: true });
        } catch {
          // The repository itself is gone. The task keeps its history.
        }
      }
      update.run(moved, id);
    }
  } finally {
    db.close();
  }
}
