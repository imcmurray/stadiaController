// 🚀 Serves the inspector page and pushes controller + Bluetooth state over a WebSocket.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { arch, endianness } from 'node:os';
import { join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { parseClientMessage, type ClientMessage } from '../shared/clientMessages.ts';
import type { BluetoothStatus, InputFrame, ServerMessage } from '../shared/protocol.ts';
import { BatteryHistory } from './batteryHistory.ts';
import { BluezClient } from './bluez.ts';
import { ControllerMonitor } from './controllerMonitor.ts';

const port = Number(process.env['PORT'] ?? '5177');
const host = process.env['HOST'] ?? '127.0.0.1';

if (!['x64', 'arm64'].includes(arch()) || endianness() !== 'LE') {
  throw new Error(`Decoding evdev events assumes a 64-bit little-endian kernel, found ${arch()} ${endianness()}`);
}
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error(`PORT must be an integer between 1 and 65535, received "${process.env['PORT']}"`);
}

const publicDirectory = join(import.meta.dirname, '..', '..', 'public');
const STATIC_FILES = new Map<string, { file: string; contentType: string }>([
  ['/', { file: 'index.html', contentType: 'text/html; charset=utf-8' }],
  ['/styles.css', { file: 'styles.css', contentType: 'text/css; charset=utf-8' }],
  ['/app.js', { file: 'app.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/app.js.map', { file: 'app.js.map', contentType: 'application/json; charset=utf-8' }],
]);

const server = createServer(async (request, response) => {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  const entry = STATIC_FILES.get(path);
  if (entry === undefined || request.method !== 'GET') {
    response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    return;
  }
  const body = await readFile(join(publicDirectory, entry.file));
  response.writeHead(200, { 'content-type': entry.contentType, 'cache-control': 'no-store' }).end(body);
});

const sockets = new WebSocketServer({ server, path: '/ws' });

function send(socket: WebSocket, message: ServerMessage): void {
  socket.send(JSON.stringify(message));
}

function broadcast(message: ServerMessage): void {
  const payload = JSON.stringify(message);
  for (const socket of sockets.clients) {
    if (socket.readyState === socket.OPEN) {
      socket.send(payload);
    }
  }
}

let bluetoothStatus: BluetoothStatus = { available: false, error: 'Not queried yet' };
let latestFrame: InputFrame | null = null;
const batteryHistory = new BatteryHistory(5000);

const monitor = new ControllerMonitor({
  controller: (controller) => {
    latestFrame = null;
    broadcast({ type: 'controller', controller });
  },
  frame: (frame) => {
    latestFrame = frame;
    broadcast({ type: 'input', frame });
  },
  hidReport: (report) => broadcast({ type: 'hidReport', report }),
  notice: (notice) => {
    console.log(`[${notice.level}] ${notice.message}`);
    broadcast({ type: 'notice', notice });
  },
  rumble: (state) => broadcast({ type: 'rumble', state }),
});

const bluez = new BluezClient();

async function handleClientMessage(message: ClientMessage): Promise<void> {
  switch (message.type) {
    case 'rumble':
      await monitor.rumble(message.strong, message.weak, message.durationMilliseconds);
      return;
    case 'stopRumble':
      await monitor.stopRumble();
      return;
    case 'refreshGatt':
      bluez.refreshGatt();
      await pollBluetooth();
      return;
  }
}

sockets.on('connection', (socket) => {
  send(socket, { type: 'bluetooth', status: bluetoothStatus });
  send(socket, { type: 'controller', controller: monitor.controller });
  send(socket, { type: 'battery', history: batteryHistory.points });
  send(socket, { type: 'rumble', state: monitor.rumbleState });
  if (latestFrame !== null) {
    send(socket, { type: 'input', frame: { ...latestFrame, events: [] } });
  }
  // 🚧 WebSocket boundary: a bad message or failed rumble write is reported to the sender, not fatal.
  socket.on('message', (data) => {
    void (async () => {
      try {
        await handleClientMessage(parseClientMessage(String(data)));
      } catch (error) {
        send(socket, { type: 'notice', notice: { level: 'error', message: error instanceof Error ? error.message : String(error) } });
      }
    })();
  });
  // 🛑 Never leave the motors running for a page that is gone.
  socket.on('close', () => {
    if (sockets.clients.size === 0) {
      void monitor.stopRumble();
    }
  });
});

let pollingBluetooth: Promise<void> | null = null;

function pollBluetooth(): Promise<void> {
  pollingBluetooth ??= (async () => {
    const status = await bluez.status();
    if (JSON.stringify(status) !== JSON.stringify(bluetoothStatus)) {
      bluetoothStatus = status;
      broadcast({ type: 'bluetooth', status });
    }
    const device = status.available ? status.devices[0] : undefined;
    if (device !== undefined && batteryHistory.record(Date.now(), device.batteryPercentage, device.connected)) {
      broadcast({ type: 'battery', history: batteryHistory.points });
    }
  })().finally(() => {
    pollingBluetooth = null;
  });
  return pollingBluetooth;
}
void pollBluetooth();
const bluetoothTimer = setInterval(() => void pollBluetooth(), 1000);

monitor.start(500);
server.listen(port, host, () => {
  console.log(`🎮 Stadia controller inspector on http://${host}:${port}`);
});

async function shutdown(): Promise<void> {
  console.log('Shutting down…');
  clearInterval(bluetoothTimer);
  await monitor.stop();
  bluez.disconnect();
  for (const socket of sockets.clients) {
    socket.terminate();
  }
  sockets.close();
  server.closeAllConnections();
  server.close();
  process.exit(0);
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
