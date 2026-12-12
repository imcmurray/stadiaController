// 🚀 Serves the inspector page and pushes controller + Bluetooth state over a WebSocket.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { arch, endianness } from 'node:os';
import { join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { parseClientMessage, type ClientMessage } from '../shared/clientMessages.ts';
import type { BluetoothStatus, InputFrame, ServerMessage } from '../shared/protocol.ts';
import { BatteryHistory } from './batteryHistory.ts';
import { BluezClient } from './bluez.ts';
import { ControllerMonitor } from './controllerMonitor.ts';
import { ActionConfigStore, defaultActionConfigPath } from './actionConfigStore.ts';
import { ActionService } from './actionService.ts';
import { injectToken, upgradeRejection } from './security.ts';
import { SystemActions } from './systemActions.ts';
import { EMPTY_VIRTUAL_INPUT } from './virtualInput.ts';

const port = Number(process.env['PORT'] ?? '5177');
const host = process.env['HOST'] ?? '127.0.0.1';

if (!['x64', 'arm64'].includes(arch()) || endianness() !== 'LE') {
  throw new Error(`Decoding evdev events assumes a 64-bit little-endian kernel, found ${arch()} ${endianness()}`);
}
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error(`PORT must be an integer between 1 and 65535, received "${process.env['PORT']}"`);
}

const sessionToken = randomBytes(24).toString('base64url');
const allowedHosts = ['127.0.0.1', 'localhost', '[::1]', ...(['0.0.0.0', '::'].includes(host) ? [] : [host])];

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
  const file = await readFile(join(publicDirectory, entry.file));
  const body = entry.file === 'index.html' ? injectToken(file.toString('utf8'), sessionToken) : file;
  response.writeHead(200, { 'content-type': entry.contentType, 'cache-control': 'no-store' }).end(body);
});

const sockets = new WebSocketServer({
  server,
  path: '/ws',
  verifyClient: ({ req }, done) => {
    const rejection = upgradeRejection(
      { host: req.headers.host, origin: req.headers.origin, url: req.url },
      { port, token: sessionToken, allowedHosts },
    );
    if (rejection !== null) {
      console.log(`[warning] Rejected WebSocket connection: ${rejection}`);
    }
    done(rejection === null, 403, rejection ?? undefined);
  },
});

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
    void actions.handleFrame(frame);
  },
  hidReport: (report) => broadcast({ type: 'hidReport', report }),
  notice: (notice) => {
    console.log(`[${notice.level}] ${notice.message}`);
    broadcast({ type: 'notice', notice });
  },
  rumble: (state) => broadcast({ type: 'rumble', state }),
});

const bluez = new BluezClient();

const systemActions = new SystemActions(
  (strength, milliseconds) => monitor.rumble(strength, strength, milliseconds),
  () => actions.publishState(),
);
const actions = await ActionService.create(new ActionConfigStore(defaultActionConfigPath()), systemActions, {
  fired: (firing) => {
    const failures = firing.results.filter((result) => !result.ok);
    console.log(`[action] ${firing.ruleName}${failures.length === 0 ? '' : ` (${failures.map((failure) => failure.error).join('; ')})`}`);
    broadcast({ type: 'actionFired', firing });
  },
  state: (state) => broadcast({ type: 'actions', state }),
});
void systemActions.start();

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
    case 'saveActionConfig':
      await actions.save(message.config);
      return;
    case 'runRule':
      await actions.runRule(message.ruleId);
      return;
    case 'virtualInput':
      monitor.applyVirtual({ buttons: message.buttons, sticks: message.sticks });
      return;
  }
}

sockets.on('connection', (socket) => {
  send(socket, { type: 'bluetooth', status: bluetoothStatus });
  send(socket, { type: 'controller', controller: monitor.controller });
  send(socket, { type: 'battery', history: batteryHistory.points });
  send(socket, { type: 'rumble', state: monitor.rumbleState });
  send(socket, { type: 'actions', state: actions.state });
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
    monitor.applyVirtual(EMPTY_VIRTUAL_INPUT);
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
  actions.stop();
  await systemActions.stop();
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
