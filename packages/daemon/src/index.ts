import crypto from 'node:crypto';
import { moveOldHome } from './db/move-old-home.js';
import { startDaemon } from './server/daemon.js';

function parsePort(raw: string | undefined): number {
  if (!raw || !raw.trim()) return 0;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    return 0;
  }
  return parsed;
}

async function main(): Promise<void> {
  const port = parsePort(process.env.KUMPANYA_PORT);
  const token = process.env.KUMPANYA_TOKEN?.trim() || crypto.randomBytes(24).toString('hex');

  const browserUrl = process.env.KUMPANYA_BROWSER_MCP_URL;
  const browserToken = process.env.KUMPANYA_BROWSER_MCP_TOKEN;
  // Agents inherit this environment and must not be able to control the daemon.
  delete process.env.KUMPANYA_TOKEN;
  delete process.env.KUMPANYA_BROWSER_MCP_URL;
  delete process.env.KUMPANYA_BROWSER_MCP_TOKEN;
  const browser =
    browserUrl && browserToken ? { url: browserUrl, token: browserToken } : undefined;

  if (!process.env.KUMPANYA_HOME?.trim()) moveOldHome();
  const daemon = await startDaemon({ port, token, browser });

  let shuttingDown = false;
  const shutdown = (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    void daemon
      .close()
      .catch(() => {})
      .finally(() => {
        process.exit(exitCode);
      });
  };

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  process.on('disconnect', () => shutdown(0));

  // Windows has no SIGTERM, so a parent that hosts the daemon as an Electron
  // utility process asks for a clean stop with a message instead.
  const { parentPort } = process as NodeJS.Process & {
    parentPort?: { on(event: 'message', listener: (event: { data: unknown }) => void): void };
  };
  parentPort?.on('message', ({ data }) => {
    if (data === 'shutdown') shutdown(0);
  });

  process.stdout.write(`READY ${JSON.stringify({ port: daemon.port, token: daemon.token })}\n`);
}

main().catch((err) => {
  const message = err instanceof Error ? err.stack || err.message : String(err);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
