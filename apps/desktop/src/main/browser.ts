import { session, shell, WebContentsView, type BrowserWindow, type Input, type Rectangle } from 'electron';

/** What the panel needs to draw its address bar. */
export interface BrowserState {
  taskId: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error: string | null;
}

interface Page {
  view: WebContentsView;
  error: string | null;
  console: string[];
  usedAt: number;
}

const PARTITION = 'persist:kumpanya-browser';
/** Keeps the page apart from scripts that belong to the site. */
const ISOLATED_WORLD = 1001;
const HIDDEN_SIZE = { x: 0, y: 0, width: 1280, height: 800 };
const LOAD_TIMEOUT_MS = 20_000;
const SETTLE_MS = 350;
const MAX_CONSOLE_LINES = 100;
const MAX_PAGES = 6;

export function normalizeAddress(input: string): string {
  const raw = input.trim();
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(raw);
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `${isLocal ? 'http' : 'https'}://${raw}`;
  const url = URL.canParse(withScheme) ? new URL(withScheme) : null;
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || /\s/.test(raw)) {
    throw new Error('Enter an http or https address.');
  }
  return url.href;
}

function isWebAddress(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/** Lists what a person could read or use on the page. Runs inside the page. */
const SNAPSHOT_SCRIPT = `(() => {
  const refs = (globalThis.__kumpanyaRefs = []);
  const lines = [];
  const selector = 'a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[contenteditable=true]';
  for (const el of document.querySelectorAll(selector)) {
    if (refs.length >= 300) break;
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
    if (el.type === 'hidden') continue;
    const label = (el.getAttribute('aria-label') || el.labels?.[0]?.innerText || el.innerText || el.placeholder || el.title || el.name || '').replace(/\\s+/g, ' ').trim().slice(0, 100);
    const kind = el.getAttribute('role') || (el.tagName === 'INPUT' ? 'input ' + el.type : el.tagName.toLowerCase());
    const value = el.type === 'password' ? (el.value ? ' value=(hidden)' : '') : 'value' in el && el.value ? ' value=' + JSON.stringify(String(el.value).slice(0, 100)) : '';
    const state = (el.disabled ? ' disabled' : '') + (el.checked ? ' checked' : '');
    lines.push('[' + refs.length + '] ' + kind + ' ' + JSON.stringify(label) + value + state);
    refs.push(el);
  }
  return { title: document.title, url: location.href, elements: lines.join('\\n'), text: (document.body?.innerText || '').slice(0, 12000) };
})()`;

function actionScript(ref: number, body: string): string {
  return `(() => {
    const el = globalThis.__kumpanyaRefs?.[${ref}];
    if (!el || !el.isConnected) return 'Element ${ref} is gone. Take a new snapshot.';
    if (el.disabled) return 'Element ${ref} is disabled.';
    el.scrollIntoView({ block: 'center' });
    ${body}
    return null;
  })()`;
}

/** One page per task, shown in the panel and driven by the task's agent. */
export class TaskBrowser {
  private readonly pages = new Map<string, Page>();
  private shown: { taskId: string; bounds: Rectangle } | null = null;
  private prepared = false;

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly onState: (state: BrowserState) => void,
    /** Returns true for a key that belongs to the app and not to the page. */
    private readonly onKey: (input: Input) => boolean,
  ) {}

  private prepareSession(): void {
    if (this.prepared) return;
    this.prepared = true;
    const ses = session.fromPartition(PARTITION);
    ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    ses.on('will-download', (event) => event.preventDefault());
  }

  private getPage(taskId: string): Page {
    const existing = this.pages.get(taskId);
    if (existing && !existing.view.webContents.isDestroyed()) {
      existing.usedAt = Date.now();
      return existing;
    }
    const window = this.getWindow();
    if (!window) throw new Error('The Kumpanya window is closed.');
    this.prepareSession();
    this.closeLeastUsed();

    const view = new WebContentsView({
      webPreferences: {
        partition: PARTITION,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    const page: Page = { view, error: null, console: [], usedAt: Date.now() };
    this.pages.set(taskId, page);
    view.setVisible(false);
    view.setBounds(HIDDEN_SIZE);
    window.contentView.addChildView(view);
    if (this.shown?.taskId === taskId) this.show(this.shown);

    const contents = view.webContents;
    const emit = () => this.emit(taskId);
    const keepOnWeb = (event: { preventDefault: () => void }, url: string) => {
      if (!isWebAddress(url)) event.preventDefault();
    };
    contents.on('will-navigate', (event) => keepOnWeb(event, event.url));
    contents.on('will-redirect', (event) => keepOnWeb(event, event.url));
    contents.setWindowOpenHandler(({ url }) => {
      if (isWebAddress(url)) void contents.loadURL(url).catch(() => {});
      return { action: 'deny' };
    });
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const reload = input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r');
      if (reload && !input.shift) contents.reload();
      else if (!this.onKey(input)) return;
      event.preventDefault();
    });
    contents.on('did-start-loading', emit);
    contents.on('did-stop-loading', emit);
    contents.on('did-navigate', () => {
      page.console = [];
      emit();
    });
    contents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) page.error = null;
    });
    contents.on('did-navigate-in-page', emit);
    contents.on('page-title-updated', emit);
    contents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      // -3 is a load that another navigation replaced.
      if (!isMainFrame || code === -3) return;
      page.error = description || `Error ${code}`;
      emit();
    });
    contents.on('console-message', (details) => {
      page.console.push(`${details.level}: ${details.message}`.slice(0, 1000));
      if (page.console.length > MAX_CONSOLE_LINES) page.console.shift();
    });
    return page;
  }

  private closeLeastUsed(): void {
    while (this.pages.size >= MAX_PAGES) {
      const oldest = [...this.pages]
        .filter(([taskId]) => taskId !== this.shown?.taskId)
        .sort((a, b) => a[1].usedAt - b[1].usedAt)[0];
      if (!oldest) return;
      this.close(oldest[0]);
    }
  }

  private emit(taskId: string): void {
    this.onState(this.getState(taskId));
  }

  getState(taskId: string): BrowserState {
    const page = this.pages.get(taskId);
    const contents = page?.view.webContents;
    if (!page || !contents || contents.isDestroyed()) {
      return { taskId, url: '', title: '', loading: false, canGoBack: false, canGoForward: false, error: null };
    }
    return {
      taskId,
      url: contents.getURL(),
      title: contents.getTitle(),
      loading: contents.isLoading(),
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      error: page.error,
    };
  }

  /** Places the task's page over the panel. Null hides whatever is shown. */
  show(target: { taskId: string; bounds: Rectangle } | null): void {
    if (this.shown && this.shown.taskId !== target?.taskId) {
      this.pages.get(this.shown.taskId)?.view.setVisible(false);
    }
    this.shown = target;
    if (!target) return;
    const page = this.pages.get(target.taskId);
    if (!page) return;
    page.view.setBounds(target.bounds);
    page.view.setVisible(true);
  }

  async navigate(taskId: string, address: string): Promise<void> {
    const url = normalizeAddress(address);
    const page = this.getPage(taskId);
    page.error = null;
    void page.view.webContents.loadURL(url).catch(() => {});
    await this.waitUntilLoaded(page);
  }

  command(taskId: string, action: 'back' | 'forward' | 'reload' | 'stop' | 'openExternal'): void {
    const contents = this.pages.get(taskId)?.view.webContents;
    if (!contents) return;
    if (action === 'back') contents.navigationHistory.goBack();
    else if (action === 'forward') contents.navigationHistory.goForward();
    else if (action === 'reload') contents.reload();
    else if (action === 'stop') contents.stop();
    else if (isWebAddress(contents.getURL())) void shell.openExternal(contents.getURL());
  }

  close(taskId: string): void {
    const page = this.pages.get(taskId);
    if (!page) return;
    this.pages.delete(taskId);
    if (this.shown?.taskId === taskId) this.shown = null;
    this.getWindow()?.contentView.removeChildView(page.view);
    page.view.webContents.close();
  }

  /** A task's extra pages are named after it: `<taskId>~browser2`. */
  closeTask(taskId: string): void {
    for (const id of [...this.pages.keys()]) {
      if (id === taskId || id.startsWith(`${taskId}~`)) this.close(id);
    }
  }

  /** The window owns the views, so they are gone once it closes. */
  forgetAll(): void {
    this.pages.clear();
    this.shown = null;
  }

  private async waitUntilLoaded(page: Page): Promise<void> {
    const deadline = Date.now() + LOAD_TIMEOUT_MS;
    do {
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    } while (page.view.webContents.isLoading() && Date.now() < deadline);
  }

  private openPage(taskId: string): Page {
    const page = this.pages.get(taskId);
    if (!page || !page.view.webContents.getURL()) {
      throw new Error('No page is open. Call browser_navigate first.');
    }
    page.usedAt = Date.now();
    return page;
  }

  private run<T>(page: Page, code: string): Promise<T> {
    return page.view.webContents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD, [
      { code },
    ]) as Promise<T>;
  }

  async snapshot(taskId: string): Promise<string> {
    const page = this.openPage(taskId);
    if (page.error) return `The page did not load: ${page.error}`;
    const found = await this.run<{ title: string; url: string; elements: string; text: string }>(
      page,
      SNAPSHOT_SCRIPT,
    );
    return `${found.title}\n${found.url}\n\nElements:\n${found.elements || '(none)'}\n\nText:\n${found.text}`;
  }

  private async act(taskId: string, ref: number, body: string): Promise<string> {
    const page = this.openPage(taskId);
    const problem = await this.run<string | null>(page, actionScript(ref, body));
    if (problem) throw new Error(problem);
    await this.waitUntilLoaded(page);
    return this.snapshot(taskId);
  }

  click(taskId: string, ref: number): Promise<string> {
    return this.act(taskId, ref, 'el.focus(); el.click();');
  }

  type(taskId: string, ref: number, text: string, submit: boolean): Promise<string> {
    const value = JSON.stringify(text);
    return this.act(
      taskId,
      ref,
      `el.focus();
      if (el.isContentEditable) {
        document.getSelection().selectAllChildren(el);
        document.execCommand('insertText', false, ${value});
      } else if (el.tagName === 'SELECT') {
        const option = [...el.options].find((o) => o.value === ${value} || o.text.trim() === ${value});
        if (!option) return 'That option does not exist.';
        el.value = option.value;
      } else {
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
        const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set;
        if (!(el instanceof proto) || !set) return 'You cannot type into this element.';
        set.call(el, ${value});
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (${submit}) {
        const init = { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true };
        if (el.dispatchEvent(new KeyboardEvent('keydown', init))) el.form?.requestSubmit();
        el.dispatchEvent(new KeyboardEvent('keyup', init));
      }`,
    );
  }

  /** Returns a PNG as base64. Works while the panel is closed. */
  async screenshot(taskId: string): Promise<string> {
    const page = this.openPage(taskId);
    const image = await page.view.webContents.capturePage(undefined, { stayHidden: true });
    if (image.isEmpty()) throw new Error('The page could not be captured.');
    const { width } = image.getSize();
    return (width > 1280 ? image.resize({ width: 1280 }) : image).toPNG().toString('base64');
  }

  consoleLines(taskId: string): string {
    return this.openPage(taskId).console.join('\n') || '(no console output)';
  }
}
