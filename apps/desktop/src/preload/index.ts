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
  notify: async (payload) => {
    await ipcRenderer.invoke('pergel:notify', payload);
  },
  onOpenTask: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, taskId: string) => cb(taskId);
    ipcRenderer.on('pergel:openTask', listener);
    return () => {
      ipcRenderer.removeListener('pergel:openTask', listener);
    };
  },
  getPathForFile: (file) => webUtils.getPathForFile(file),
  minimizeWindow: async () => {
    await ipcRenderer.invoke('pergel:windowMinimize');
  },
  toggleMaximizeWindow: async () => {
    const res = (await ipcRenderer.invoke('pergel:windowToggleMaximize')) as {
      maximized?: boolean;
    };
    return Boolean(res?.maximized);
  },
  closeWindow: async () => {
    await ipcRenderer.invoke('pergel:windowClose');
  },
  isWindowMaximized: async () => {
    const res = (await ipcRenderer.invoke('pergel:windowIsMaximized')) as {
      maximized?: boolean;
    };
    return Boolean(res?.maximized);
  },
  onWindowMaximizedChange: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { maximized?: boolean }) => {
      cb(Boolean(payload?.maximized));
    };
    ipcRenderer.on('pergel:windowState', listener);
    return () => {
      ipcRenderer.removeListener('pergel:windowState', listener);
    };
  },
};

contextBridge.exposeInMainWorld('pergelHost', hostApi);
