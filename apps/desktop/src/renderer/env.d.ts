/// <reference types="vite/client" />

export type StavePlatform = 'win32' | 'darwin' | 'linux' | string;

export interface StaveBootstrap {
  port: number;
  token: string;
  platform: StavePlatform;
}

export interface StaveHostApi {
  platform: StavePlatform;
  getBootstrap: () => Promise<StaveBootstrap>;
  setTheme: (theme: 'light' | 'dark') => Promise<{ ok: boolean }>;
  pickDirectory: () => Promise<string | null>;
  openPath: (targetPath: string) => Promise<string>;
  openInEditor: (
    targetPath: string,
    editor?: 'code' | 'cursor'
  ) => Promise<{ ok: boolean; editor?: string; error?: string }>;
  openInTerminal: (cwd: string) => Promise<{ ok: boolean; error?: string }>;
  setAttention: (count: number) => Promise<{ ok: boolean }>;
}

declare global {
  interface Window {
    staveHost?: StaveHostApi;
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
