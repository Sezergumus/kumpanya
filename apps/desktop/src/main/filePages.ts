import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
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
  m4v: 'video/mp4',
  // Chromium plays the usual content of these files, but only under this name.
  mov: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  pdf: 'application/pdf',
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

/** Players jump to a place in a file by asking for a part of it. */
function readRange(header: string | null, size: number): { start: number; end: number } | 'outside' | null {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? [];
  if (!from && !to) return null;
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return start > end ? 'outside' : { start, end };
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
      const { size } = await fsp.stat(real);
      const range = readRange(request.headers.get('Range'), size);
      if (range === 'outside') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      const { start, end } = range ?? { start: 0, end: size - 1 };
      const body = size > 0 ? Readable.toWeb(fs.createReadStream(real, { start, end })) : null;
      return new Response(body as ReadableStream | null, {
        status: range ? 206 : 200,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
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
