import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { protocol } from 'electron';

/**
 * Shows pages and pictures a bot made. They load from their own address, so links to style
 * sheets and images next to them work. The page runs in a sandboxed frame without an origin:
 * it cannot reach the app or read other files with a script.
 */
const SCHEME = 'kumpanya-file';

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  mp4: 'video/mp4',
  webm: 'video/webm',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
};
/** Fonts and module scripts only load when they are shared on purpose. */
const SHARED_RE = /^(css|m?js|woff2?|ttf|otf)$/;

const folders = new Map<string, string>();

/** Must run before the app is ready. */
export function registerFileScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ]);
}

/** The address under which the files of a folder load. */
export function shareFolder(root: string): string {
  const known = [...folders].find(([, dir]) => dir === root)?.[0];
  const id = known ?? crypto.randomBytes(12).toString('hex');
  folders.set(id, root);
  return `${SCHEME}://${id}/`;
}

export function serveFiles(): void {
  const refuse = (status: number) => new Response(null, { status });
  protocol.handle(SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      const root = folders.get(url.hostname);
      const file = decodeURIComponent(url.pathname).slice(1);
      const extension = path.extname(file).slice(1).toLowerCase();
      const type = TYPES[extension];
      if (!root || !type || file.split(/[\\/]/).some((part) => part.startsWith('.'))) return refuse(404);
      const realRoot = await fsp.realpath(root);
      const real = await fsp.realpath(path.join(realRoot, file));
      const relative = path.relative(realRoot, real);
      if (relative.split(path.sep)[0] === '..' || path.isAbsolute(relative)) return refuse(404);
      return new Response(new Uint8Array(await fsp.readFile(real)), {
        headers: {
          'Content-Type': type,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          ...(SHARED_RE.test(extension) ? { 'Access-Control-Allow-Origin': '*' } : {}),
        },
      });
    } catch {
      return refuse(404);
    }
  });
}
