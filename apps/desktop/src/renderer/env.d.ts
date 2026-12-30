/// <reference types="vite/client" />

export type PergelPlatform = 'win32' | 'darwin' | 'linux' | string;

export interface PergelBootstrap {
  port: number;
  token: string;
  platform: PergelPlatform;
}

export interface PergelHostApi {
  platform: PergelPlatform;
  getBootstrap: () => Promise<PergelBootstrap>;
  setTheme: (theme: 'light' | 'dark') => Promise<{ ok: boolean }>;
  pickDirectory: () => Promise<string | null>;
  openPath: (targetPath: string) => Promise<string>;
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
    pergelHost?: PergelHostApi;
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
