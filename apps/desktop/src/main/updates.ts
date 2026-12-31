import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import electronUpdater from 'electron-updater';

export interface UpdateState {
  /** `off`: this copy cannot update itself, such as one started from the source code. */
  status: 'off' | 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'failed';
  /** The version that is on its way or ready. */
  next?: string;
  percent?: number;
}

const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

/** The file the installer puts beside the app. It says where updates come from. */
function readSource(): string | null {
  try {
    return fs.readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8');
  } catch {
    return null;
  }
}

/** The web page with all releases, when they are on GitHub. */
export function getReleasesUrl(): string | null {
  const source = readSource() ?? '';
  const read = (key: string) => new RegExp(`^${key}: *['"]?([\\w.-]+)['"]?\\s*$`, 'm').exec(source)?.[1];
  const owner = read('owner');
  const repo = read('repo');
  return read('provider') === 'github' && owner && repo ? `https://github.com/${owner}/${repo}/releases` : null;
}

/** Looks for new versions and downloads them. They are installed when the app closes. */
export class AppUpdates {
  private state: UpdateState = { status: 'off' };
  /** A check nobody asked for fails in silence, such as one without a network. */
  private asked = false;

  constructor(private readonly onState: (state: UpdateState) => void) {}

  start(): void {
    if (!app.isPackaged || !readSource()) return;
    const { autoUpdater } = electronUpdater;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = null;
    autoUpdater.on('update-not-available', () => this.set({ status: this.asked ? 'latest' : 'idle' }));
    autoUpdater.on('update-available', ({ version }) =>
      this.set({ status: 'downloading', next: version, percent: 0 }),
    );
    autoUpdater.on('download-progress', ({ percent }) =>
      this.set({ ...this.state, status: 'downloading', percent: Math.floor(percent) }),
    );
    autoUpdater.on('update-downloaded', ({ version }) => this.set({ status: 'ready', next: version }));
    autoUpdater.on('error', () => this.set({ status: this.asked ? 'failed' : 'idle' }));
    this.set({ status: 'idle' });
    setTimeout(() => void this.check(false), FIRST_CHECK_MS);
    setInterval(() => void this.check(false), CHECK_EVERY_MS);
  }

  getState(): UpdateState {
    return this.state;
  }

  async check(asked: boolean): Promise<void> {
    const { status } = this.state;
    if (status === 'off' || status === 'ready') return;
    this.asked = asked || (this.asked && (status === 'checking' || status === 'downloading'));
    if (status === 'checking' || status === 'downloading') return;
    this.set({ status: 'checking' });
    try {
      await electronUpdater.autoUpdater.checkForUpdates();
    } catch {
      // The `error` event has set the state.
    }
  }

  /** Closes the app, installs the new version and opens it. The daemon must be stopped before. */
  install(): void {
    electronUpdater.autoUpdater.quitAndInstall(true, true);
  }

  private set(state: UpdateState): void {
    this.state = state;
    this.onState(state);
  }
}
