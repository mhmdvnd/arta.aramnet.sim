import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { PriceHub } from './hub';
import { IP_BLOCK_CLOSE_CODE, signChannel } from './pusher-auth';
import { PUSHER_APP, getState } from './store';
import type { SocketView } from './types';

const PONG_TIMEOUT_MS = 30_000;
const MIN_PROTOCOL = 5;

/** Pusher close / error codes used by the real service. */
const CODE = {
  APP_NOT_FOUND: 4001,
  UNSUPPORTED_PROTOCOL: 4007,
  UNAUTHORIZED: IP_BLOCK_CLOSE_CODE,
  PONG_TIMEOUT: 4201,
} as const;

interface Connection {
  socketId: string;
  ws: WebSocket;
  connectedAt: string;
  channels: Set<string>;
  lastActivity: number;
  pingSentAt: number | null;
  lastPongAt: string | null;
}

interface PusherFrame {
  event?: string;
  channel?: string;
  data?: unknown;
}

function newSocketId(): string {
  const part = () => crypto.randomInt(1, 2_000_000_000);
  return `${part()}.${part()}`;
}

function send(ws: WebSocket, event: string, data: unknown, channel?: string): void {
  // Pusher sends `data` as a JSON-encoded string.
  const frame: Record<string, unknown> = { event, data: typeof data === 'string' ? data : JSON.stringify(data) };
  if (channel) frame.channel = channel;
  ws.send(JSON.stringify(frame));
}

function sendError(ws: WebSocket, code: number | null, text: string): void {
  // pusher:error carries an object, not a string.
  ws.send(JSON.stringify({ event: 'pusher:error', data: { code, message: text } }));
}

function parseData(data: unknown): Record<string, unknown> {
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
}

/** Fake Pusher v7 server on `/app/{APP_KEY}?protocol=7`, sharing the HTTP port. */
export class PusherServer implements PriceHub {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly connections = new Map<string, Connection>();
  private readonly timer: NodeJS.Timeout;

  constructor() {
    this.timer = setInterval(() => this.keepAlive(), 1_000);
    this.timer.unref();
  }

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    if (getState().settings.ipBlocked) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const url = new URL(req.url ?? '/', 'http://localhost');
    const appKey = decodeURIComponent(url.pathname.replace(/^\/app\//, ''));
    const protocol = Number(url.searchParams.get('protocol'));
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      if (appKey !== PUSHER_APP.appKey) {
        sendError(ws, CODE.APP_NOT_FOUND, `App key ${appKey} not in this cluster.`);
        ws.close(CODE.APP_NOT_FOUND, 'App key not found');
        return;
      }
      if (!Number.isFinite(protocol) || protocol < MIN_PROTOCOL) {
        sendError(ws, CODE.UNSUPPORTED_PROTOCOL, 'Unsupported protocol version');
        ws.close(CODE.UNSUPPORTED_PROTOCOL, 'Unsupported protocol version');
        return;
      }
      this.accept(ws);
    });
  }

  private accept(ws: WebSocket): void {
    const conn: Connection = {
      socketId: newSocketId(),
      ws,
      connectedAt: new Date().toISOString(),
      channels: new Set(),
      lastActivity: Date.now(),
      pingSentAt: null,
      lastPongAt: null,
    };
    this.connections.set(conn.socketId, conn);
    ws.on('message', (raw) => this.onMessage(conn, raw.toString()));
    ws.on('close', () => this.connections.delete(conn.socketId));
    ws.on('error', () => this.connections.delete(conn.socketId));
    send(ws, 'pusher:connection_established', {
      socket_id: conn.socketId,
      activity_timeout: getState().settings.vendor.pingIntervalSec,
    });
  }

  private onMessage(conn: Connection, raw: string): void {
    conn.lastActivity = Date.now();
    let frame: PusherFrame;
    try {
      frame = JSON.parse(raw) as PusherFrame;
    } catch {
      sendError(conn.ws, null, 'Invalid JSON');
      return;
    }
    const data = parseData(frame.data);
    switch (frame.event) {
      case 'pusher:ping':
        send(conn.ws, 'pusher:pong', {});
        return;
      case 'pusher:pong':
        conn.pingSentAt = null;
        conn.lastPongAt = new Date().toISOString();
        return;
      case 'pusher:subscribe':
        this.subscribe(conn, String(data.channel ?? ''), String(data.auth ?? ''));
        return;
      case 'pusher:unsubscribe':
        conn.channels.delete(String(data.channel ?? ''));
        return;
      default:
        return; // client events are not supported, ignore like Pusher with them disabled
    }
  }

  private subscribe(conn: Connection, channel: string, auth: string): void {
    if (!channel) {
      sendError(conn.ws, null, 'Channel name is required');
      return;
    }
    if (channel.startsWith('private-') && auth !== signChannel(conn.socketId, channel)) {
      sendError(conn.ws, null, `Invalid signature: Expected HMAC SHA256 hex digest of ${conn.socketId}:${channel}`);
      return;
    }
    conn.channels.add(channel);
    send(conn.ws, 'pusher_internal:subscription_succeeded', {}, channel);
  }

  /** Server ping after `activity_timeout` of silence; close 4201 when no pong comes back. */
  private keepAlive(): void {
    const now = Date.now();
    const intervalMs = getState().settings.vendor.pingIntervalSec * 1000;
    for (const conn of this.connections.values()) {
      if (conn.pingSentAt !== null) {
        if (now - conn.pingSentAt > PONG_TIMEOUT_MS) conn.ws.close(CODE.PONG_TIMEOUT, 'Pong reply not received');
        continue;
      }
      if (now - conn.lastActivity >= intervalMs) {
        conn.pingSentAt = now;
        send(conn.ws, 'pusher:ping', {});
      }
    }
  }

  publish(channel: string, event: string, data: unknown): number {
    let count = 0;
    for (const conn of this.connections.values()) {
      if (conn.channels.has(channel)) {
        send(conn.ws, event, data, channel);
        count += 1;
      }
    }
    return count;
  }

  listSockets(): SocketView[] {
    return [...this.connections.values()].map((c) => ({
      socketId: c.socketId,
      connectedAt: c.connectedAt,
      channels: [...c.channels],
      lastPongAt: c.lastPongAt,
    }));
  }

  closeAll(code: number, reason: string): void {
    for (const conn of this.connections.values()) conn.ws.close(code, reason);
  }
}
