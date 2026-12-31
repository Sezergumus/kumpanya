/// <reference types="vite/client" />
import type { RunPlan } from '@kumpanya/protocol';

export type KumpanyaPlatform = 'win32' | 'darwin' | 'linux' | string;

export interface KumpanyaBootstrap {
  port: number;
  token: string;
  platform: KumpanyaPlatform;
}

export interface BrowserState {
  taskId: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error: string | null;
}

export interface BrowserTarget {
  taskId: string;
  bounds: { x: number; y: number; width: number; height: number };
}

export type BrowserAction = 'back' | 'forward' | 'reload' | 'stop' | 'openExternal' | 'close' | 'closeTask';

export interface KumpanyaBrowserApi {
  /** Places the task's page over the given area. Null hides it. */
  show: (target: BrowserTarget | null) => Promise<void>;
  getState: (taskId: string) => Promise<BrowserState>;
  navigate: (taskId: string, address: string) => Promise<{ ok: boolean; error?: string }>;
  command: (taskId: string, action: BrowserAction) => Promise<void>;
  onState: (cb: (state: BrowserState) => void) => () => void;
  /** Called when an agent uses the browser of a task. */
  onUsed: (cb: (taskId: string) => void) => () => void;
}

export interface TerminalOutput {
  taskId: string;
  data: string;
  /** Characters produced so far, this output included. */
  end: number;
}

export interface TerminalSnapshot {
  ok: boolean;
  error?: string;
  /** False when the shell was already running. */
  fresh: boolean;
  buffer: string;
  end: number;
  windowsBuild?: number;
  /** A command that is through. Only its output is left. */
  ended?: boolean;
}

export interface KumpanyaTerminalApi {
  /** Starts a shell for the task, or returns the running one with its recent output. */
  open: (taskId: string, cwd: string, cols: number, rows: number) => Promise<TerminalSnapshot>;
  write: (taskId: string, data: string) => Promise<void>;
  resize: (taskId: string, cols: number, rows: number) => Promise<void>;
  close: (id: string) => Promise<void>;
  /** Closes every shell of a task. Resolves once they are gone. */
  closeTask: (taskId: string) => Promise<void>;
  onOutput: (cb: (output: TerminalOutput) => void) => () => void;
  onExit: (cb: (taskId: string) => void) => () => void;
}

export interface DevServerState {
  taskId: string;
  /** `failed` and `stopped` keep their output until the next start. */
  status: 'starting' | 'ready' | 'stopped' | 'failed';
  /** Grows with every start. */
  start: number;
  port: number;
  url?: string;
}

export interface KumpanyaDevServerApi {
  list: () => Promise<DevServerState[]>;
  /** Starts the project of a task on its own port. Stops the one that runs. */
  start: (taskId: string, plan: RunPlan) => Promise<{ ok: boolean; error?: string }>;
  stop: (taskId: string) => Promise<void>;
  /** The end of what it wrote, as plain text. */
  output: (taskId: string) => Promise<string>;
  onState: (cb: (state: DevServerState) => void) => () => void;
}

export interface AppInfo {
  version: string;
  system: string;
  dataFolder: string;
  /** Null when this copy does not come from a release. */
  releasesUrl: string | null;
}

export interface UpdateState {
  /** `off`: this copy cannot update itself. */
  status: 'off' | 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'failed';
  next?: string;
  percent?: number;
}

export interface KumpanyaUpdatesApi {
  getState: () => Promise<UpdateState>;
  check: () => Promise<void>;
  /** Asks first when bots are still working. */
  install: () => Promise<void>;
  onState: (cb: (state: UpdateState) => void) => () => void;
}

export interface KumpanyaHostApi {
  getAppInfo: () => Promise<AppInfo>;
  updates: KumpanyaUpdatesApi;
  devServer: KumpanyaDevServerApi;
  terminal: KumpanyaTerminalApi;
  browser: KumpanyaBrowserApi;
  platform: KumpanyaPlatform;
  getBootstrap: () => Promise<KumpanyaBootstrap>;
  setTheme: (theme: 'light' | 'dark') => Promise<{ ok: boolean }>;
  /** Percent of what lies behind the window that shows through it. */
  setTransparency: (percent: number) => Promise<void>;
  /** A shortcut pressed inside an embedded page, where the window does not see it. */
  onShortcut: (cb: (id: string) => void) => () => void;
  /** Size of the whole window. 1 is normal. */
  setZoom: (factor: number) => void;
  pickDirectory: () => Promise<string | null>;
  openPath: (targetPath: string) => Promise<string>;
  showInFolder: (targetPath: string) => Promise<void>;
  /** Gives the address under which pages and pictures in this folder can be shown. */
  shareFolder: (root: string) => Promise<string>;
  openInEditor: (
    targetPath: string,
    editor?: 'code' | 'cursor'
  ) => Promise<{ ok: boolean; editor?: string; error?: string }>;
  openInTerminal: (cwd: string) => Promise<{ ok: boolean; error?: string }>;
  setAttention: (count: number) => Promise<{ ok: boolean }>;
  /** Shows a desktop notification unless the window is focused. */
  notify: (payload: { title: string; body: string; taskId: string }) => Promise<void>;
  onOpenTask: (cb: (taskId: string) => void) => () => void;
  getPathForFile: (file: File) => string;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;
  onWindowMaximizedChange: (cb: (maximized: boolean) => void) => () => void;
}

declare global {
  interface Window {
    kumpanyaHost?: KumpanyaHostApi;
  }
}

interface ImportMetaEnv {
  readonly VITE_DAEMON_PORT?: string;
  readonly VITE_DAEMON_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

export {};
