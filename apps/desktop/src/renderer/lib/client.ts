import type {
  DaemonWsMessage,
  RpcMethod,
  RpcParams,
  RpcResponse,
  RpcResult,
} from '@kumpanya/protocol';
import type { KumpanyaBootstrap, KumpanyaPlatform } from '../env';

export class RpcError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
  }
}

export function detectPlatform(): KumpanyaPlatform {
  if (window.kumpanyaHost?.platform) {
    return window.kumpanyaHost.platform;
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  if (ua.includes('mac')) return 'darwin';
  if (ua.includes('win')) return 'win32';
  return 'linux';
}

export async function getDaemonBootstrap(): Promise<KumpanyaBootstrap> {
  if (window.kumpanyaHost?.getBootstrap) {
    return window.kumpanyaHost.getBootstrap();
  }

  const params = new URLSearchParams(window.location.search);
  const queryPort = params.get('port');
  const queryToken = params.get('token');
  if (queryPort && queryToken) {
    const port = Number.parseInt(queryPort, 10);
    if (Number.isFinite(port) && port > 0) {
      return { port, token: queryToken, platform: detectPlatform() };
    }
  }

  const envPort = import.meta.env.VITE_DAEMON_PORT;
  const envToken = import.meta.env.VITE_DAEMON_TOKEN;
  if (envPort && envToken) {
    const port = Number.parseInt(envPort, 10);
    if (Number.isFinite(port) && port > 0) {
      return { port, token: envToken, platform: detectPlatform() };
    }
  }

  throw new Error(
    'No daemon connection found. Launch Kumpanya desktop or provide ?port=<port>&token=<token> in preview mode.'
  );
}

let requestCounter = 0;

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export class DaemonClient {
  readonly port: number;
  readonly token: string;
  private ws: WebSocket | null = null;
  private closed = false;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private messageListeners = new Set<(msg: DaemonWsMessage) => void>();
  private statusListeners = new Set<(status: ConnectionStatus) => void>();
  private status: ConnectionStatus = 'connecting';

  constructor(bootstrap: KumpanyaBootstrap) {
    this.port = bootstrap.port;
    this.token = bootstrap.token;
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  get isConnected(): boolean {
    return this.status === 'connected';
  }

  get connectionStatus(): ConnectionStatus {
    return this.status;
  }

  async rpc<M extends RpcMethod>(method: M, params: RpcParams<M>): Promise<RpcResult<M>> {
    requestCounter += 1;
    const id = `req_${requestCounter}`;
    const res = await fetch(`${this.baseUrl}/rpc`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify({ id, method, params }),
    });

    const text = await res.text();
    let payload: RpcResponse<RpcResult<M>>;
    try {
      payload = JSON.parse(text) as RpcResponse<RpcResult<M>>;
    } catch {
      throw new RpcError(
        'PARSE_ERROR',
        `Unexpected response (${res.status}) from daemon for ${method}`
      );
    }

    if (!res.ok || !payload.ok) {
      const errCode = payload.error?.code ?? `HTTP_${res.status}`;
      const errMsg = payload.error?.message ?? `RPC ${method} failed (${res.status})`;
      throw new RpcError(errCode, errMsg);
    }

    return payload.result as RpcResult<M>;
  }

  onMessage(listener: (msg: DaemonWsMessage) => void): () => void {
    this.messageListeners.add(listener);
    return () => {
      this.messageListeners.delete(listener);
    };
  }

  onConnectionStatus(listener: (status: ConnectionStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  connect(): void {
    this.closed = false;
    this.setStatus('connecting');
    this.openSocket();
  }

  disconnect(): void {
    this.closed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close errors.
      }
      this.ws = null;
    }
    this.setStatus('disconnected');
  }

  private setStatus(value: ConnectionStatus): void {
    if (this.status === value) return;
    this.status = value;
    for (const listener of this.statusListeners) {
      listener(value);
    }
  }

  private openSocket(): void {
    if (this.closed) return;
    const url = `ws://127.0.0.1:${this.port}/ws?token=${encodeURIComponent(this.token)}`;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.setStatus('disconnected');
      this.scheduleReconnect();
      return;
    }
    this.ws = socket;

    socket.addEventListener('open', () => {
      this.reconnectAttempt = 0;
      this.setStatus('connected');
    });

    socket.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as DaemonWsMessage;
        for (const listener of this.messageListeners) {
          listener(msg);
        }
      } catch {
        // Ignore malformed WebSocket payloads.
      }
    });

    socket.addEventListener('close', () => {
      if (this.ws === socket) {
        this.ws = null;
      }
      if (!this.closed) {
        this.setStatus('disconnected');
        this.scheduleReconnect();
      }
    });

    socket.addEventListener('error', () => {
      try {
        socket.close();
      } catch {
        // Ignore.
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer !== null) return;
    const delay = Math.min(4000, 350 * 2 ** Math.min(this.reconnectAttempt, 4));
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
}
