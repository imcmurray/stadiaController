// 🖥️ Performs combo actions on the desktop: keys through the Rust helper's virtual keyboard,
// media and notifications over the session D-Bus, commands as detached processes, and rumble.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import dbus from 'dbus-next';
import type { Action, MediaCommand } from '../shared/actionConfig.ts';
import { parseKeyboardShortcut } from '../shared/keyboardShortcut.ts';
import type { HelperStatus } from '../shared/protocol.ts';
import type { ActionExecutor } from './actionService.ts';
import { InputHelper } from './inputHelper.ts';

export const HELPER_BINARY = join(import.meta.dirname, '..', '..', 'helper', 'target', 'release', 'stadia-input-helper');

const MPRIS_PREFIX = 'org.mpris.MediaPlayer2.';
const MPRIS_METHODS: Record<MediaCommand, string> = { playPause: 'PlayPause', next: 'Next', previous: 'Previous', stop: 'Stop' };
const NOTIFICATION_TIMEOUT_MILLISECONDS = 5000;

export interface MediaPlayerCandidate {
  name: string;
  status: string;
}

export function chooseMediaPlayer(players: readonly MediaPlayerCandidate[]): string {
  const chosen = players.find((player) => player.status === 'Playing')
    ?? players.find((player) => player.status === 'Paused')
    ?? players[0];
  if (chosen === undefined) {
    throw new Error('No media player is running');
  }
  return chosen.name;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function call(proxy: dbus.ClientInterface, method: string, ...args: unknown[]): Promise<unknown> {
  const member = proxy[method];
  if (typeof member !== 'function') {
    throw new Error(`D-Bus interface does not expose ${method}`);
  }
  return member.apply(proxy, args);
}

export type Rumble = (strength: number, milliseconds: number) => Promise<void>;

export class SystemActions implements ActionExecutor {
  readonly #rumble: Rumble;
  readonly #onHelperStatus: () => void;
  #helper: InputHelper | null = null;
  #helperStatus: HelperStatus = { available: false, error: 'Starting input helper…' };
  #sessionBus: dbus.MessageBus | null = null;

  constructor(rumble: Rumble, onHelperStatus: () => void) {
    this.#rumble = rumble;
    this.#onHelperStatus = onHelperStatus;
  }

  get helperStatus(): HelperStatus {
    return this.#helperStatus;
  }

  #setHelperStatus(status: HelperStatus): void {
    if (status.available !== this.#helperStatus.available || status.error !== this.#helperStatus.error) {
      this.#helperStatus = status;
      this.#onHelperStatus();
    }
  }

  #describeHelperFailure(error: unknown): string {
    const message = errorMessage(error);
    return message.includes('ENOENT') ? 'Input helper is not built; run "npm run build:helper"' : message;
  }

  // 🦀 (Re)starts the helper when needed and opens its virtual keyboard, so installing the udev
  // rule or building the helper takes effect on the next key action without restarting the server.
  async #keyboardHelper(): Promise<InputHelper> {
    if (this.#helper === null || this.#helper.failure !== null) {
      this.#helper = InputHelper.start(HELPER_BINARY, []);
    }
    try {
      await this.#helper.request({ op: 'keyboard.open' });
    } catch (error) {
      this.#setHelperStatus({ available: false, error: this.#describeHelperFailure(error) });
      throw new Error(this.#describeHelperFailure(error));
    }
    this.#setHelperStatus({ available: true, error: null });
    return this.#helper;
  }

  async start(): Promise<void> {
    await this.#keyboardHelper().catch(() => undefined);
  }

  #bus(): dbus.MessageBus {
    this.#sessionBus ??= dbus.sessionBus();
    return this.#sessionBus;
  }

  async #media(command: MediaCommand): Promise<void> {
    const bus = this.#bus();
    const daemon = (await bus.getProxyObject('org.freedesktop.DBus', '/org/freedesktop/DBus')).getInterface('org.freedesktop.DBus');
    const names = (await call(daemon, 'ListNames')) as string[];
    const players: MediaPlayerCandidate[] = [];
    for (const name of names.filter((candidate) => candidate.startsWith(MPRIS_PREFIX))) {
      const properties = (await bus.getProxyObject(name, '/org/mpris/MediaPlayer2')).getInterface('org.freedesktop.DBus.Properties');
      const status = (await call(properties, 'Get', 'org.mpris.MediaPlayer2.Player', 'PlaybackStatus')) as dbus.Variant;
      players.push({ name, status: String(status.value) });
    }
    const player = (await bus.getProxyObject(chooseMediaPlayer(players), '/org/mpris/MediaPlayer2')).getInterface('org.mpris.MediaPlayer2.Player');
    await call(player, MPRIS_METHODS[command]);
  }

  async #notify(title: string, body: string): Promise<void> {
    const notifications = (await this.#bus().getProxyObject('org.freedesktop.Notifications', '/org/freedesktop/Notifications'))
      .getInterface('org.freedesktop.Notifications');
    await call(notifications, 'Notify', 'Stadia Controller', 0, 'input-gaming', title, body, [], {}, NOTIFICATION_TIMEOUT_MILLISECONDS);
  }

  #command(program: string, args: readonly string[]): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(program, args, { detached: true, stdio: 'ignore' });
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
      child.once('error', (error) => reject(new Error(`Cannot run ${program}: ${errorMessage(error)}`)));
    });
  }

  async perform(action: Exclude<Action, { kind: 'switchProfile' }>): Promise<void> {
    switch (action.kind) {
      case 'keys': {
        const helper = await this.#keyboardHelper();
        await helper.request({ op: 'keyboard.tap', codes: parseKeyboardShortcut(action.shortcut).codes });
        return;
      }
      case 'media':
        return this.#media(action.command);
      case 'notify':
        return this.#notify(action.title, action.body);
      case 'command':
        return this.#command(action.program, action.arguments);
      case 'rumble':
        return this.#rumble(action.strength, action.milliseconds);
    }
  }

  async stop(): Promise<void> {
    await this.#helper?.stop();
    this.#sessionBus?.disconnect();
  }
}
