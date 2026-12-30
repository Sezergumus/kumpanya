import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TaskBrowser } from './browser';

const MAX_BODY_BYTES = 1024 * 1024;
const FALLBACK_PROTOCOL = '2025-06-18';

const REF = { type: 'number', description: 'Element number from the last snapshot' };

const TOOLS = [
  {
    name: 'browser_navigate',
    description:
      "Open an http or https address in Kumpanya's built-in browser, which the user can watch. Returns the page text and its numbered elements.",
    inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
  },
  {
    name: 'browser_snapshot',
    description: 'Read the open page again: its text and its numbered elements.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'browser_click',
    description: 'Click an element. Returns the page afterwards.',
    inputSchema: { type: 'object', properties: { ref: REF }, required: ['ref'] },
  },
  {
    name: 'browser_type',
    description:
      'Replace the text of a field or choose an option of a select. Set submit to press Enter afterwards.',
    inputSchema: {
      type: 'object',
      properties: { ref: REF, text: { type: 'string' }, submit: { type: 'boolean' } },
      required: ['ref', 'text'],
    },
  },
  {
    name: 'browser_screenshot',
    description: 'Take a picture of the visible part of the open page.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'browser_console',
    description: 'Read the console messages of the open page.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
];

type ToolContent = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

async function callTool(
  browser: TaskBrowser,
  taskId: string,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolContent[]> {
  const text = (value: string): ToolContent[] => [{ type: 'text', text: value }];
  switch (name) {
    case 'browser_navigate':
      await browser.navigate(taskId, String(args.url ?? ''));
      return text(await browser.snapshot(taskId));
    case 'browser_snapshot':
      return text(await browser.snapshot(taskId));
    case 'browser_click':
      return text(await browser.click(taskId, Math.trunc(Number(args.ref))));
    case 'browser_type':
      return text(
        await browser.type(taskId, Math.trunc(Number(args.ref)), String(args.text ?? ''), args.submit === true),
      );
    case 'browser_screenshot':
      return [{ type: 'image', data: await browser.screenshot(taskId), mimeType: 'image/png' }];
    case 'browser_console':
      return text(browser.consoleLines(taskId));
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Gives agents the built-in browser over MCP. It listens on loopback only, and
 * the task id in the address decides which page an agent can touch.
 */
export async function startBrowserMcp(
  browser: TaskBrowser,
  onUse: (taskId: string) => void,
): Promise<{ url: string; token: string }> {
  const token = crypto.randomBytes(24).toString('hex');
  const expected = Buffer.from(`Bearer ${token}`);

  const server = http.createServer((req, res) => {
    const reply = (status: number, body?: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const handle = async () => {
      const given = Buffer.from(req.headers.authorization ?? '');
      if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
        return reply(401);
      }
      const taskId = /^\/mcp\/([\w-]+)$/.exec(req.url ?? '')?.[1];
      // Web pages always send an Origin on a POST. Agent CLIs do not.
      if (!taskId || req.headers.origin) return reply(404);
      if (req.method !== 'POST') return reply(405);

      let message: { id?: string | number; method?: string; params?: Record<string, unknown> };
      try {
        message = JSON.parse(await readBody(req)) as typeof message;
      } catch {
        return reply(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      }
      if (message.id === undefined) return reply(202);
      const ok = (result: unknown) => reply(200, { jsonrpc: '2.0', id: message.id, result });

      switch (message.method) {
        case 'initialize':
          return ok({
            protocolVersion: message.params?.protocolVersion ?? FALLBACK_PROTOCOL,
            capabilities: { tools: {} },
            serverInfo: { name: 'kumpanya-browser', version: '1.0.0' },
          });
        case 'ping':
          return ok({});
        case 'tools/list':
          return ok({ tools: TOOLS });
        case 'tools/call': {
          const name = String(message.params?.name ?? '');
          const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
          try {
            onUse(taskId);
            return ok({ content: await callTool(browser, taskId, name, args) });
          } catch (err) {
            const text = err instanceof Error ? err.message : String(err);
            return ok({ content: [{ type: 'text', text }], isError: true });
          }
        }
        default:
          return reply(200, {
            jsonrpc: '2.0',
            id: message.id,
            error: { code: -32601, message: 'Method not found' },
          });
      }
    };
    void handle().catch(() => {
      if (!res.headersSent) reply(500);
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  server.unref();
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, token };
}
