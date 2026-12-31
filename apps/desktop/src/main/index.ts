import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  shell,
  utilityProcess,
  type UtilityProcess,
} from 'electron';

import { TaskBrowser } from './browser';
import { startBrowserMcp } from './browserMcp';
import { MAX_TRANSPARENCY, type RunPlan } from '@kumpanya/protocol';
import { DevServers } from './devServers';
import { registerFileScheme, serveFiles, shareFolder } from './filePages';
import { TaskTerminals } from './terminal';
import { AppUpdates, getReleasesUrl } from './updates';
import { matchInPage } from '../renderer/lib/shortcuts';

interface BootstrapInfo {
  port: number;
  token: string;
  platform: NodeJS.Platform;
}

const mainDir = path.dirname(fileURLToPath(import.meta.url));

const THEME_COLORS = {
  light: { bg: '#ffffff', overlay: '#ffffff', symbol: '#62656c' },
  dark: { bg: '#141517', overlay: '#141517', symbol: '#a2a5ac' },
} as const;

let mainWindow: BrowserWindow | null = null;
let daemonProcess: UtilityProcess | null = null;
let bootstrap: BootstrapInfo | null = null;
let currentTheme: 'light' | 'dark' = 'light';
let isQuitting = false;
let quitReady = false;
let quitCheckPending = false;

/** Keeps notifications from being garbage collected before they are clicked. */
const openNotifications = new Set<Notification>();

const DAEMON_SHUTDOWN_TIMEOUT_MS = 6000;

/** Keeps the sign-ins of the built-in browser from when the app was called Pergel. */
function moveOldBrowserData(): void {
  const partitions = path.join(app.getPath('userData'), 'Partitions');
  const from = path.join(partitions, 'pergel-browser');
  const to = path.join(partitions, 'kumpanya-browser');
  try {
    if (fs.existsSync(from) && !fs.existsSync(to)) fs.renameSync(from, to);
  } catch {
    // The user can sign in again.
  }
}

function resolveDaemonEntry(): string {
  const candidates = [
    path.resolve(mainDir, '../../../../packages/daemon/dist/index.js'),
    path.resolve(mainDir, '../../../../packages/daemon/dist/index.mjs'),
    path.resolve(mainDir, '../../../packages/daemon/dist/index.js'),
    path.resolve(mainDir, '../../../packages/daemon/dist/index.mjs'),
    path.resolve(process.resourcesPath, 'daemon/index.js'),
    path.resolve(process.resourcesPath, 'daemon/index.mjs'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `Could not locate built @kumpanya/daemon entry. Checked:\n${candidates.join('\n')}`
  );
}

function resolvePreloadPath(): string {
  const cjsPath = path.join(mainDir, '../preload/index.cjs');
  if (fs.existsSync(cjsPath)) {
    return cjsPath;
  }
  return path.join(mainDir, '../preload/index.js');
}

function resolveAppIcon(): Electron.NativeImage | undefined {
  // The .ico has a simpler drawing for the small sizes.
  const file = process.platform === 'win32' ? 'kumpanya-app-icon.ico' : 'kumpanya-app-icon-1024.png';
  const candidates = [
    path.resolve(mainDir, '../../assets', file),
    path.resolve(process.resourcesPath, file),
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const img = nativeImage.createFromPath(candidate);
    if (!img.isEmpty()) {
      return img;
    }
  }
  return undefined;
}

function sendToWindow(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

/** Sends a shortcut from an embedded page to the window. */
function passShortcut(input: Electron.Input): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const id = matchInPage(
    {
      key: input.key,
      ctrlKey: input.control,
      metaKey: input.meta,
      shiftKey: input.shift,
      altKey: input.alt,
    },
    process.platform,
  );
  if (!id) return false;
  mainWindow.webContents.focus();
  sendToWindow('kumpanya:shortcut', id);
  return true;
}

/**
 * The default menu closes the window with Ctrl+W and reloads it with Ctrl+R, which loses what the
 * user was writing. Only a Mac needs a menu, for copy and paste.
 */
function setAppMenu(): void {
  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate([
          { role: 'appMenu' },
          { role: 'editMenu' },
          { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'front' }] },
        ])
      : null,
  );
}

const browser = new TaskBrowser(
  () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
  (state) => sendToWindow('kumpanya:browserState', state),
  passShortcut,
);

const terminals = new TaskTerminals(
  (output) => sendToWindow('kumpanya:terminalOutput', output),
  (taskId) => sendToWindow('kumpanya:terminalExit', taskId),
);

const devServers = new DevServers(terminals, (state) => sendToWindow('kumpanya:devServerState', state));

async function startDaemon(): Promise<BootstrapInfo> {
  const envPort = process.env.KUMPANYA_DAEMON_PORT;
  const envToken = process.env.KUMPANYA_DAEMON_TOKEN;
  if (envPort && envToken) {
    const parsedPort = Number.parseInt(envPort, 10);
    if (Number.isFinite(parsedPort) && parsedPort > 0) {
      return { port: parsedPort, token: envToken, platform: process.platform };
    }
  }

  const token = crypto.randomBytes(24).toString('hex');
  const daemonEntry = resolveDaemonEntry();
  const browserMcp = await startBrowserMcp(browser, (taskId) =>
    sendToWindow('kumpanya:browserUsed', taskId),
  );

  return new Promise<BootstrapInfo>((resolve, reject) => {
    let settled = false;
    let stdoutBuffer = '';
    const stderrLines: string[] = [];

    const child = utilityProcess.fork(daemonEntry, [], {
      stdio: 'pipe',
      serviceName: 'kumpanya-daemon',
      env: {
        ...process.env,
        KUMPANYA_PORT: '0',
        KUMPANYA_TOKEN: token,
        KUMPANYA_BROWSER_MCP_URL: browserMcp.url,
        KUMPANYA_BROWSER_MCP_TOKEN: browserMcp.token,
      },
    });
    daemonProcess = child;

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      const tail = stderrLines.slice(-10).join('\n');
      reject(
        new Error(
          `Timed out waiting for Kumpanya daemon to report READY (15s).${tail ? `\n\n${tail}` : ''}`
        )
      );
    }, 15_000);

    const handleLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line.startsWith('READY ')) return;
      const jsonPart = line.slice('READY '.length).trim();
      try {
        const parsed = JSON.parse(jsonPart) as { port?: number; token?: string };
        if (typeof parsed.port === 'number' && parsed.port > 0) {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          resolve({
            port: parsed.port,
            token: typeof parsed.token === 'string' && parsed.token ? parsed.token : token,
            platform: process.platform,
          });
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error(`Malformed READY payload from daemon: ${String(err)}`));
        }
      }
    };

    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? '';
      for (const line of lines) {
        handleLine(line);
      }
    });

    child.stderr?.on('data', (chunk: Buffer | string) => {
      const text = chunk.toString();
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) {
          stderrLines.push(line);
          if (stderrLines.length > 40) {
            stderrLines.shift();
          }
        }
      }
    });

    child.on('exit', (code) => {
      if (daemonProcess === child) {
        daemonProcess = null;
      }
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        const tail = stderrLines.slice(-12).join('\n');
        reject(
          new Error(
            `Kumpanya daemon exited unexpectedly with code ${code ?? 'unknown'}.${tail ? `\n\n${tail}` : ''}`
          )
        );
      } else if (!isQuitting) {
        dialog.showErrorBox(
          'Kumpanya daemon stopped',
          `The local daemon process exited with code ${code ?? 'unknown'}. Restart Kumpanya to continue.`
        );
      }
    });
  });
}

const updates = new AppUpdates((state) => sendToWindow('kumpanya:updateState', state));

/** Lets the daemon stop its agent processes first, then kills it if it hangs. */
async function stopDaemon(): Promise<void> {
  const child = daemonProcess;
  if (!child) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      child.kill();
      resolve();
    }, DAEMON_SHUTDOWN_TIMEOUT_MS);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.postMessage('shutdown');
  });
  daemonProcess = null;
}

async function countActiveRuns(): Promise<number> {
  // An external daemon keeps its agents running after this window closes.
  if (!bootstrap || !daemonProcess) return 0;
  try {
    const res = await fetch(`http://127.0.0.1:${bootstrap.port}/rpc`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bootstrap.token}`,
      },
      body: JSON.stringify({ id: 'quit', method: 'health', params: {} }),
      signal: AbortSignal.timeout(1500),
    });
    const payload = (await res.json()) as { result?: { activeRuns?: number } };
    return payload.result?.activeRuns ?? 0;
  } catch {
    return 0;
  }
}

async function confirmQuit(): Promise<boolean> {
  const count = await countActiveRuns();
  if (count === 0) return true;
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    title: 'Kumpanya',
    message: count === 1 ? 'A bot is still working.' : `${count} bots are still working.`,
    detail: 'Quitting stops the work. Changes already written to their worktrees are kept.',
    buttons: ['Keep running', 'Stop and quit'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const { response } =
    mainWindow && !mainWindow.isDestroyed()
      ? await dialog.showMessageBox(mainWindow, options)
      : await dialog.showMessageBox(options);
  return response === 1;
}

async function quitGracefully(leave = () => app.quit()): Promise<void> {
  if (quitCheckPending) return;
  quitCheckPending = true;
  try {
    if (!(await confirmQuit())) return;
    isQuitting = true;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
    await Promise.all([stopDaemon(), terminals.closeAll()]);
    quitReady = true;
    leave();
  } finally {
    quitCheckPending = false;
  }
}

function applyWindowTheme(theme: 'light' | 'dark'): void {
  currentTheme = theme;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const palette = THEME_COLORS[theme];
  mainWindow.setBackgroundColor(palette.bg);
}

function createWindow(): BrowserWindow {
  const palette = THEME_COLORS[currentTheme];
  const icon = resolveAppIcon();
  const win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Kumpanya',
    ...(icon ? { icon } : {}),
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    backgroundColor: palette.bg,
    ...(process.platform === 'darwin'
      ? {
          trafficLightPosition: { x: 14, y: 13 },
        }
      : {}),
    webPreferences: {
      preload: resolvePreloadPath(),
      // The PDF viewer of Chromium counts as a plugin.
      plugins: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const emitWindowState = () => {
    if (!win.isDestroyed()) {
      win.webContents.send('kumpanya:windowState', { maximized: win.isMaximized() });
    }
  };
  win.on('maximize', emitWindowState);
  win.on('unmaximize', emitWindowState);
  win.on('enter-full-screen', emitWindowState);
  win.on('leave-full-screen', emitWindowState);

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const contents = win.webContents;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
    } else if (!app.isPackaged && input.control && input.shift && input.key.toLowerCase() === 'i') {
      contents.toggleDevTools();
    } else {
      // Pages and PDFs in the chat are frames that keep their keys to themselves.
      const inFrame = contents.focusedFrame && contents.focusedFrame !== contents.mainFrame;
      if (!inFrame || !passShortcut(input)) return;
    }
    event.preventDefault();
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('focus', () => {
    if (process.platform === 'win32') {
      win.flashFrame(false);
    }
    if (process.platform === 'darwin') {
      app.setBadgeCount(0);
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Closing the last window quits the app, so ask before the window is gone.
  win.on('close', (event) => {
    if (quitReady || process.platform === 'darwin') return;
    event.preventDefault();
    app.quit();
  });

  win.on('closed', () => {
    browser.forgetAll();
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(mainDir, '../renderer/index.html'));
  }

  mainWindow = win;
  return win;
}

function spawnDetached(command: string, args: string[], cwd?: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(command, args, {
        cwd: cwd && fs.existsSync(cwd) ? cwd : undefined,
        detached: true,
        shell: false,
        windowsHide: true,
        stdio: 'ignore',
      });
      child.once('error', () => resolve(false));
      child.once('spawn', () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('kumpanya:getBootstrap', () => {
    if (!bootstrap) {
      throw new Error('Daemon bootstrap is not ready yet.');
    }
    return bootstrap;
  });

  ipcMain.handle('kumpanya:setTheme', (_event, theme: unknown) => {
    if (theme === 'light' || theme === 'dark') {
      applyWindowTheme(theme);
    }
    return { ok: true };
  });

  ipcMain.handle('kumpanya:setTransparency', (_event, percent: unknown) => {
    const value = Math.min(MAX_TRANSPARENCY, Math.max(0, Number(percent) || 0));
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setOpacity(1 - value / 100);
  });

  ipcMain.handle('kumpanya:windowMinimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
    return { ok: true };
  });

  ipcMain.handle('kumpanya:windowToggleMaximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { maximized: false };
    }
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    return { maximized: mainWindow.isMaximized() };
  });

  ipcMain.handle('kumpanya:windowClose', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
    return { ok: true };
  });

  ipcMain.handle('kumpanya:windowIsMaximized', () => {
    return {
      maximized: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized()),
    };
  });

  ipcMain.handle('kumpanya:appInfo', () => ({
    version: app.getVersion(),
    system: `${os.version()} ${os.release()} ${process.arch}`,
    dataFolder: process.env.KUMPANYA_HOME?.trim() || path.join(os.homedir(), '.kumpanya'),
    releasesUrl: getReleasesUrl(),
  }));
  ipcMain.handle('kumpanya:updateState', () => updates.getState());
  ipcMain.handle('kumpanya:updateCheck', () => updates.check(true));
  ipcMain.handle('kumpanya:updateInstall', async () => {
    if (updates.getState().status === 'ready') await quitGracefully(() => updates.install());
  });

  ipcMain.handle('kumpanya:pickDirectory', async () => {
    const targetWindow = mainWindow ?? BrowserWindow.getFocusedWindow();
    const options: Electron.OpenDialogOptions = {
      title: 'Open Git repository',
      properties: ['openDirectory'],
    };
    const result = targetWindow
      ? await dialog.showOpenDialog(targetWindow, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0] ?? null;
  });

  ipcMain.handle('kumpanya:openPath', async (_event, targetPath: unknown) => {
    if (typeof targetPath !== 'string' || !targetPath.trim()) {
      return 'Invalid path';
    }
    return shell.openPath(targetPath);
  });

  ipcMain.handle('kumpanya:showInFolder', (_event, targetPath: unknown) => {
    if (typeof targetPath === 'string' && targetPath.trim()) shell.showItemInFolder(targetPath);
  });

  ipcMain.handle('kumpanya:shareFolder', (_event, root: unknown) => {
    if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('Invalid folder');
    return shareFolder(root);
  });

  ipcMain.handle(
    'kumpanya:openInEditor',
    async (_event, targetPath: unknown, editor: unknown) => {
      if (typeof targetPath !== 'string' || !targetPath.trim()) {
        return { ok: false, error: 'Invalid path' };
      }
      const preferred = editor === 'cursor' ? 'cursor' : 'code';
      const fallback = preferred === 'cursor' ? 'code' : 'cursor';
      if (await spawnDetached(preferred, [targetPath])) {
        return { ok: true, editor: preferred };
      }
      if (await spawnDetached(fallback, [targetPath])) {
        return { ok: true, editor: fallback };
      }
      if (process.platform === 'win32') {
        const ext = '.cmd';
        if (await spawnDetached(`${preferred}${ext}`, [targetPath])) {
          return { ok: true, editor: preferred };
        }
      }
      return { ok: false, error: `Could not launch ${preferred} or ${fallback}.` };
    }
  );

  ipcMain.handle('kumpanya:openInTerminal', async (_event, cwd: unknown) => {
    if (typeof cwd !== 'string' || !cwd.trim() || !fs.existsSync(cwd)) {
      return { ok: false, error: 'Directory does not exist.' };
    }
    if (process.platform === 'win32') {
      if (await spawnDetached('wt.exe', ['-d', cwd])) {
        return { ok: true };
      }
      if (await spawnDetached('cmd.exe', ['/c', 'start', 'cmd.exe', '/k', `cd /d "${cwd}"`], cwd)) {
        return { ok: true };
      }
      return { ok: false, error: 'Could not launch terminal.' };
    }
    if (process.platform === 'darwin') {
      if (await spawnDetached('open', ['-a', 'Terminal', cwd])) {
        return { ok: true };
      }
      return { ok: false, error: 'Could not launch Terminal.app.' };
    }
    const linuxTerminals: Array<[string, string[]]> = [
      ['x-terminal-emulator', ['--working-directory', cwd]],
      ['gnome-terminal', ['--working-directory', cwd]],
      ['konsole', ['--workdir', cwd]],
      ['xterm', []],
    ];
    for (const [cmd, args] of linuxTerminals) {
      if (await spawnDetached(cmd, args, cwd)) {
        return { ok: true };
      }
    }
    return { ok: false, error: 'No supported terminal emulator found.' };
  });

  ipcMain.handle('kumpanya:browserShow', (_event, target: unknown) => {
    const { taskId, bounds } = (target ?? {}) as { taskId?: unknown; bounds?: Electron.Rectangle };
    if (typeof taskId !== 'string' || !bounds || !mainWindow) {
      browser.show(null);
      return;
    }
    // The renderer measures in CSS pixels, which differ once the window is zoomed.
    const zoom = mainWindow.webContents.getZoomFactor();
    const scale = (value: number) => Math.round(value * zoom);
    browser.show({
      taskId,
      bounds: {
        x: scale(bounds.x),
        y: scale(bounds.y),
        width: scale(bounds.width),
        height: scale(bounds.height),
      },
    });
  });

  ipcMain.handle('kumpanya:browserState', (_event, taskId: unknown) =>
    browser.getState(String(taskId)),
  );

  ipcMain.handle('kumpanya:browserNavigate', async (_event, taskId: unknown, address: unknown) => {
    try {
      await browser.navigate(String(taskId), String(address));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('kumpanya:browserCommand', (_event, taskId: unknown, action: unknown) => {
    if (action === 'close') {
      browser.close(String(taskId));
    } else if (action === 'closeTask') {
      browser.closeTask(String(taskId));
    } else if (
      action === 'back' ||
      action === 'forward' ||
      action === 'reload' ||
      action === 'stop' ||
      action === 'openExternal'
    ) {
      browser.command(String(taskId), action);
    }
  });

  ipcMain.handle(
    'kumpanya:terminalOpen',
    (_event, taskId: unknown, cwd: unknown, cols: unknown, rows: unknown) =>
      terminals.open(String(taskId), typeof cwd === 'string' ? cwd : '', Number(cols), Number(rows)),
  );

  ipcMain.handle('kumpanya:terminalWrite', (_event, taskId: unknown, data: unknown) => {
    if (typeof data === 'string') terminals.write(String(taskId), data);
  });

  ipcMain.handle('kumpanya:terminalResize', (_event, taskId: unknown, cols: unknown, rows: unknown) =>
    terminals.resize(String(taskId), Number(cols), Number(rows)),
  );

  ipcMain.handle('kumpanya:terminalClose', (_event, taskId: unknown) =>
    terminals.close(String(taskId)),
  );

  ipcMain.handle('kumpanya:terminalCloseTask', async (_event, taskId: unknown) => {
    await terminals.closeTask(String(taskId));
    devServers.forget(String(taskId));
  });

  ipcMain.handle('kumpanya:devServerList', () => devServers.list());

  ipcMain.handle('kumpanya:devServerStart', async (_event, taskId: unknown, plan: unknown) => {
    const { folder, command, setup, marker } = (plan ?? {}) as Partial<RunPlan>;
    if (typeof folder !== 'string' || typeof command !== 'string') {
      return { ok: false, error: 'Nothing to start.' };
    }
    try {
      await devServers.start(String(taskId), { folder, command, setup, marker });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('kumpanya:devServerStop', (_event, taskId: unknown) =>
    devServers.stop(String(taskId)),
  );

  ipcMain.handle('kumpanya:devServerOutput', (_event, taskId: unknown) =>
    devServers.getOutput(String(taskId)),
  );

  ipcMain.handle('kumpanya:notify', (_event, payload: unknown) => {
    const { title, body, taskId } = (payload ?? {}) as Record<string, unknown>;
    if (typeof title !== 'string' || typeof body !== 'string' || typeof taskId !== 'string') return;
    if (!Notification.isSupported() || mainWindow?.isFocused()) return;
    const notification = new Notification({ title, body, icon: resolveAppIcon() });
    openNotifications.add(notification);
    notification.on('close', () => openNotifications.delete(notification));
    notification.on('click', () => {
      openNotifications.delete(notification);
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send('kumpanya:openTask', taskId);
    });
    notification.show();
  });

  ipcMain.handle('kumpanya:setAttention', (_event, count: unknown) => {
    const badge = typeof count === 'number' && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) {
      if (process.platform === 'win32') {
        mainWindow.flashFrame(badge > 0);
      }
      if (process.platform === 'darwin') {
        app.setBadgeCount(badge);
      }
    } else if (process.platform === 'darwin' && badge === 0) {
      app.setBadgeCount(0);
    }
    return { ok: true };
  });
}

// Windows only shows notifications from an app it can identify.
if (process.platform === 'win32') {
  app.setAppUserModelId(app.isPackaged ? 'dev.kumpanya.desktop' : process.execPath);
}

app.on('before-quit', (event) => {
  if (quitReady || !hasInstanceLock) return;
  event.preventDefault();
  void quitGracefully();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && bootstrap) {
    createWindow();
  }
});

// A second instance would start another daemon on the same data folder and mark
// the first one's live runs as cancelled, so hand over to the open window instead.
const hasInstanceLock = app.requestSingleInstanceLock();
if (!hasInstanceLock) {
  app.quit();
}

app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (bootstrap) createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

registerFileScheme();

void app.whenReady().then(async () => {
  if (!hasInstanceLock) return;
  setAppMenu();
  registerIpcHandlers();
  serveFiles();
  moveOldBrowserData();
  try {
    bootstrap = await startDaemon();
    createWindow();
    updates.start();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    dialog.showErrorBox('Failed to start Kumpanya', message);
    app.quit();
  }
});
