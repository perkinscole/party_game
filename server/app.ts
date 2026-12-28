import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { Room } from './room.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const HEARTBEAT_MS = 4000;

function isThisComputer(req: IncomingMessage): boolean {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
}

/** Stops other websites open on the host computer from connecting to the game. */
function isOwnPage(req: IncomingMessage): boolean {
  const { origin, host } = req.headers;
  if (!origin) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function createApp(room: Room, distDir: string): Server {
  const server = createServer(async (req, res) => {
    const reply = (status: number, type: string, body: string | Buffer) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-cache' });
      res.end(body);
    };
    let path: string;
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      return reply(400, 'text/plain', 'Bad address');
    }
    if (path === '/api/room' && isThisComputer(req)) {
      return reply(200, 'application/json', JSON.stringify({ code: room.code }));
    }
    if (path === '/') path = '/index.html';
    if (path === '/host') path = '/host.html';
    const file = normalize(join(distDir, path));
    if (!file.startsWith(distDir + sep)) return reply(404, 'text/plain', 'Not found');
    try {
      reply(200, TYPES[extname(file)] ?? 'application/octet-stream', await readFile(file));
    } catch {
      reply(404, 'text/plain', 'Not found');
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 100_000 });
  server.on('upgrade', (req, socket, head) => {
    const path = (req.url ?? '').split('?')[0];
    const allowed = isOwnPage(req)
      && (path === '/ws/phone' || (path === '/ws/host' && isThisComputer(req)));
    if (!allowed) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws, path === '/ws/host'));
  });

  // A phone that locks or leaves the Wi-Fi may never say goodbye, so check on each one.
  const alive = new WeakSet<WebSocket>();
  function connect(ws: WebSocket, isHost: boolean): void {
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => room.closed(ws));
    ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (typeof msg !== 'object' || msg === null) return;
      if (isHost) room.fromHost(ws, msg);
      else room.fromPhone(ws, msg);
    });
    if (isHost) room.setHost(ws);
  }
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, HEARTBEAT_MS);
  server.on('close', () => {
    clearInterval(heartbeat);
  });

  return server;
}
