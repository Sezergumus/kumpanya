import { contextBridge, ipcRenderer } from 'electron';

export interface StaveBootstrap {
  port: number;
  token: string;
  platform: NodeJS.Platform;
}

export interface StaveHostApi {
  platform: NodeJS.Platform;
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

const hostApi: StaveHostApi = {
  platform: process.platform,
  getBootstrap: () => ipcRenderer.invoke('stave:getBootstrap') as Promise<StaveBootstrap>,
  setTheme: (theme) => ipcRenderer.invoke('stave:setTheme', theme) as Promise<{ ok: boolean }>,
  pickDirectory: () => ipcRenderer.invoke('stave:pickDirectory') as Promise<string | null>,
  openPath: (targetPath) => ipcRenderer.invoke('stave:openPath', targetPath) as Promise<string>,
  openInEditor: (targetPath, editor) =>
    ipcRenderer.invoke('stave:openInEditor', targetPath, editor) as Promise<{
      ok: boolean;
      editor?: string;
      error?: string;
    }>,
  openInTerminal: (cwd) =>
    ipcRenderer.invoke('stave:openInTerminal', cwd) as Promise<{ ok: boolean; error?: string }>,
  setAttention: (count) =>
    ipcRenderer.invoke('stave:setAttention', count) as Promise<{ ok: boolean }>,
};

contextBridge.exposeInMainWorld('staveHost', hostApi);
