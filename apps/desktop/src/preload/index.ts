import { contextBridge, ipcRenderer, webUtils } from 'electron';

export interface PergelBootstrap {
  port: number;
  token: string;
  platform: NodeJS.Platform;
}

export interface PergelHostApi {
  platform: NodeJS.Platform;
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
  getPathForFile: (file: File) => string;
}

const hostApi: PergelHostApi = {
  platform: process.platform,
  getBootstrap: () => ipcRenderer.invoke('pergel:getBootstrap') as Promise<PergelBootstrap>,
  setTheme: (theme) => ipcRenderer.invoke('pergel:setTheme', theme) as Promise<{ ok: boolean }>,
  pickDirectory: () => ipcRenderer.invoke('pergel:pickDirectory') as Promise<string | null>,
  openPath: (targetPath) => ipcRenderer.invoke('pergel:openPath', targetPath) as Promise<string>,
  openInEditor: (targetPath, editor) =>
    ipcRenderer.invoke('pergel:openInEditor', targetPath, editor) as Promise<{
      ok: boolean;
      editor?: string;
      error?: string;
    }>,
  openInTerminal: (cwd) =>
    ipcRenderer.invoke('pergel:openInTerminal', cwd) as Promise<{ ok: boolean; error?: string }>,
  setAttention: (count) =>
    ipcRenderer.invoke('pergel:setAttention', count) as Promise<{ ok: boolean }>,
  getPathForFile: (file) => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('pergelHost', hostApi);
