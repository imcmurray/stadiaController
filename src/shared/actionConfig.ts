// 🧩 Combo-action configuration: profiles of rules, each a trigger plus the actions it runs.
// Stored as JSON in ~/.config/stadia-controller/actions.json and validated strictly on load and save.
import { MAXIMUM_RUMBLE_MILLISECONDS } from './limits.ts';
import { parseKeyboardShortcut } from './keyboardShortcut.ts';
import { BUTTON_LABELS, isStadiaButton, type StadiaButton } from './stadiaLayout.ts';

export const ACTION_CONFIG_VERSION = 1;
export const MEDIA_COMMANDS = ['playPause', 'next', 'previous', 'stop'] as const;
export type MediaCommand = (typeof MEDIA_COMMANDS)[number];

export const HOLD_MILLISECONDS_RANGE = { minimum: 200, maximum: 10_000 } as const;
export const DOUBLE_TAP_MILLISECONDS_RANGE = { minimum: 150, maximum: 1000 } as const;
const MAXIMUM_COMBO_BUTTONS = 4;
const MAXIMUM_ACTIONS = 8;

export type Trigger =
  | { kind: 'combo'; buttons: StadiaButton[] }
  | { kind: 'hold'; button: StadiaButton; milliseconds: number }
  | { kind: 'doubleTap'; button: StadiaButton; withinMilliseconds: number };

export type Action =
  | { kind: 'keys'; shortcut: string }
  | { kind: 'media'; command: MediaCommand }
  | { kind: 'notify'; title: string; body: string }
  | { kind: 'command'; program: string; arguments: string[] }
  | { kind: 'rumble'; strength: number; milliseconds: number }
  | { kind: 'switchProfile'; profile: string };

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: Trigger;
  actions: Action[];
}

export interface Profile {
  name: string;
  modifier: StadiaButton | null;
  rules: Rule[];
}

export interface ActionConfig {
  version: 1;
  enabled: boolean;
  activeProfile: string;
  profiles: Profile[];
}

// ✅ Validation -------------------------------------------------------------------

class ConfigError extends Error {}

type Fields = Record<string, unknown>;

function fail(path: string, message: string): never {
  throw new ConfigError(`${path}: ${message}`);
}

function object(value: unknown, path: string, allowed: readonly string[]): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(path, 'must be an object');
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail(path, `unknown property "${key}"`);
  }
  return value as Fields;
}

function array(value: unknown, path: string, minimum: number, maximum: number): unknown[] {
  if (!Array.isArray(value)) fail(path, 'must be an array');
  if (value.length < minimum || value.length > maximum) fail(path, `must have ${minimum}–${maximum} entries`);
  return value;
}

function text(value: unknown, path: string, maximumLength: number): string {
  if (typeof value !== 'string' || value.trim() === '') fail(path, 'must be a non-empty string');
  if (value.length > maximumLength) fail(path, `must be at most ${maximumLength} characters`);
  return value;
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail(path, 'must be true or false');
  return value;
}

function integer(value: unknown, path: string, minimum: number, maximum: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < minimum || value > maximum) {
    fail(path, `must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
}

function button(value: unknown, path: string): StadiaButton {
  if (typeof value !== 'string' || !isStadiaButton(value)) fail(path, `${JSON.stringify(value)} is not a Stadia button`);
  return value;
}

function parseTrigger(value: unknown, path: string, modifier: StadiaButton | null): Trigger {
  const kind = object(value, path, ['kind', 'buttons', 'button', 'milliseconds', 'withinMilliseconds'])['kind'];
  const notModifier = (candidate: StadiaButton, at: string) => {
    if (candidate === modifier) fail(at, `"${candidate}" is the profile modifier`);
    return candidate;
  };
  switch (kind) {
    case 'combo': {
      const fields = object(value, path, ['kind', 'buttons']);
      const buttons = array(fields['buttons'], `${path}.buttons`, 1, MAXIMUM_COMBO_BUTTONS)
        .map((entry, index) => button(entry, `${path}.buttons[${index}]`));
      buttons.forEach((entry) => notModifier(entry, `${path}.buttons`));
      if (new Set(buttons).size !== buttons.length) fail(`${path}.buttons`, 'must not repeat a button');
      return { kind, buttons };
    }
    case 'hold': {
      const fields = object(value, path, ['kind', 'button', 'milliseconds']);
      return {
        kind,
        button: notModifier(button(fields['button'], `${path}.button`), `${path}.button`),
        milliseconds: integer(fields['milliseconds'], `${path}.milliseconds`, HOLD_MILLISECONDS_RANGE.minimum, HOLD_MILLISECONDS_RANGE.maximum),
      };
    }
    case 'doubleTap': {
      const fields = object(value, path, ['kind', 'button', 'withinMilliseconds']);
      return {
        kind,
        button: notModifier(button(fields['button'], `${path}.button`), `${path}.button`),
        withinMilliseconds: integer(fields['withinMilliseconds'], `${path}.withinMilliseconds`, DOUBLE_TAP_MILLISECONDS_RANGE.minimum, DOUBLE_TAP_MILLISECONDS_RANGE.maximum),
      };
    }
    default:
      fail(`${path}.kind`, `${JSON.stringify(kind)} is not combo, hold or doubleTap`);
  }
}

function parseAction(value: unknown, path: string): Action {
  const kind = object(value, path, ['kind', 'shortcut', 'command', 'title', 'body', 'program', 'arguments', 'strength', 'milliseconds', 'profile'])['kind'];
  switch (kind) {
    case 'keys': {
      const shortcut = text(object(value, path, ['kind', 'shortcut'])['shortcut'], `${path}.shortcut`, 80);
      try {
        parseKeyboardShortcut(shortcut);
      } catch (error) {
        fail(`${path}.shortcut`, error instanceof Error ? error.message : String(error));
      }
      return { kind, shortcut };
    }
    case 'media': {
      const command = object(value, path, ['kind', 'command'])['command'];
      if (typeof command !== 'string' || !(MEDIA_COMMANDS as readonly string[]).includes(command)) {
        fail(`${path}.command`, `must be one of ${MEDIA_COMMANDS.join(', ')}`);
      }
      return { kind, command: command as MediaCommand };
    }
    case 'notify': {
      const fields = object(value, path, ['kind', 'title', 'body']);
      const body = fields['body'];
      if (typeof body !== 'string' || body.length > 500) fail(`${path}.body`, 'must be a string of at most 500 characters');
      return { kind, title: text(fields['title'], `${path}.title`, 200), body };
    }
    case 'command': {
      const fields = object(value, path, ['kind', 'program', 'arguments']);
      return {
        kind,
        program: text(fields['program'], `${path}.program`, 500),
        arguments: array(fields['arguments'], `${path}.arguments`, 0, 32).map((argument, index) => {
          if (typeof argument !== 'string') fail(`${path}.arguments[${index}]`, 'must be a string');
          return argument;
        }),
      };
    }
    case 'rumble': {
      const fields = object(value, path, ['kind', 'strength', 'milliseconds']);
      const strength = fields['strength'];
      if (typeof strength !== 'number' || !Number.isFinite(strength) || strength < 0 || strength > 1) {
        fail(`${path}.strength`, 'must be a number between 0 and 1');
      }
      return { kind, strength, milliseconds: integer(fields['milliseconds'], `${path}.milliseconds`, 1, MAXIMUM_RUMBLE_MILLISECONDS) };
    }
    case 'switchProfile':
      return { kind, profile: text(object(value, path, ['kind', 'profile'])['profile'], `${path}.profile`, 60) };
    default:
      fail(`${path}.kind`, `${JSON.stringify(kind)} is not keys, media, notify, command, rumble or switchProfile`);
  }
}

function triggerKey(trigger: Trigger): string {
  switch (trigger.kind) {
    case 'combo':
      return `combo:${[...trigger.buttons].sort().join('+')}`;
    case 'hold':
      return `hold:${trigger.button}`;
    case 'doubleTap':
      return `doubleTap:${trigger.button}`;
  }
}

export function parseActionConfig(value: unknown): ActionConfig {
  const fields = object(value, 'config', ['version', 'enabled', 'activeProfile', 'profiles']);
  if (fields['version'] !== ACTION_CONFIG_VERSION) fail('version', `must be ${ACTION_CONFIG_VERSION}`);
  const profiles = array(fields['profiles'], 'profiles', 1, 20).map((entry, profileIndex): Profile => {
    const path = `profiles[${profileIndex}]`;
    const profileFields = object(entry, path, ['name', 'modifier', 'rules']);
    const modifier = profileFields['modifier'] === null ? null : button(profileFields['modifier'], `${path}.modifier`);
    const triggers = new Map<string, string>();
    const rules = array(profileFields['rules'], `${path}.rules`, 0, 100).map((ruleEntry, ruleIndex): Rule => {
      const rulePath = `${path}.rules[${ruleIndex}]`;
      const ruleFields = object(ruleEntry, rulePath, ['id', 'name', 'enabled', 'trigger', 'actions']);
      const id = text(ruleFields['id'], `${rulePath}.id`, 64);
      if (!/^[A-Za-z0-9_-]+$/.test(id)) fail(`${rulePath}.id`, 'may only contain letters, digits, - and _');
      const name = text(ruleFields['name'], `${rulePath}.name`, 80);
      const trigger = parseTrigger(ruleFields['trigger'], `${rulePath}.trigger`, modifier);
      const existing = triggers.get(triggerKey(trigger));
      if (existing !== undefined) fail(`${rulePath}.trigger`, `same trigger as rule "${existing}"`);
      triggers.set(triggerKey(trigger), name);
      return {
        id,
        name,
        enabled: boolean(ruleFields['enabled'], `${rulePath}.enabled`),
        trigger,
        actions: array(ruleFields['actions'], `${rulePath}.actions`, 1, MAXIMUM_ACTIONS)
          .map((action, actionIndex) => parseAction(action, `${rulePath}.actions[${actionIndex}]`)),
      };
    });
    return { name: text(profileFields['name'], `${path}.name`, 60), modifier, rules };
  });

  const names = profiles.map((profile) => profile.name);
  names.forEach((name, index) => {
    if (names.indexOf(name) !== index) fail(`profiles[${index}].name`, `"${name}" is used by another profile`);
  });
  const ruleIds = new Set<string>();
  profiles.forEach((profile, profileIndex) => profile.rules.forEach((rule, ruleIndex) => {
    const rulePath = `profiles[${profileIndex}].rules[${ruleIndex}]`;
    if (ruleIds.has(rule.id)) fail(`${rulePath}.id`, `"${rule.id}" is used by another rule`);
    ruleIds.add(rule.id);
    rule.actions.forEach((action, actionIndex) => {
      if (action.kind === 'switchProfile' && !names.includes(action.profile)) {
        fail(`${rulePath}.actions[${actionIndex}].profile`, `no profile named "${action.profile}"`);
      }
    });
  }));
  const activeProfile = text(fields['activeProfile'], 'activeProfile', 60);
  if (!names.includes(activeProfile)) fail('activeProfile', `no profile named "${activeProfile}"`);
  return { version: ACTION_CONFIG_VERSION, enabled: boolean(fields['enabled'], 'enabled'), activeProfile, profiles };
}

// 🗣️ Descriptions -----------------------------------------------------------------

function seconds(milliseconds: number): string {
  return `${Number((milliseconds / 1000).toFixed(2))} s`;
}

export function describeTrigger(trigger: Trigger, modifier: StadiaButton | null): string {
  const prefix = modifier === null ? '' : `${BUTTON_LABELS[modifier]} + `;
  switch (trigger.kind) {
    case 'combo':
      return prefix + trigger.buttons.map((entry) => BUTTON_LABELS[entry]).join(' + ');
    case 'hold':
      return `${prefix}hold ${BUTTON_LABELS[trigger.button]} ${seconds(trigger.milliseconds)}`;
    case 'doubleTap':
      return `${prefix}double-tap ${BUTTON_LABELS[trigger.button]}`;
  }
}

const MEDIA_LABELS: Record<MediaCommand, string> = { playPause: 'Play / pause', next: 'Next track', previous: 'Previous track', stop: 'Stop' };

export function describeAction(action: Action): string {
  switch (action.kind) {
    case 'keys':
      return `Press ${action.shortcut}`;
    case 'media':
      return `Media: ${MEDIA_LABELS[action.command]}`;
    case 'notify':
      return `Notify "${action.title}"`;
    case 'command':
      return `Run ${[action.program, ...action.arguments].join(' ')}`;
    case 'rumble':
      return `Rumble ${Math.round(action.strength * 100)}% for ${action.milliseconds} ms`;
    case 'switchProfile':
      return `Switch to ${action.profile}`;
  }
}

// 📦 Defaults -----------------------------------------------------------------------

const TICK: Action = { kind: 'rumble', strength: 0.35, milliseconds: 70 };

export const DEFAULT_ACTION_CONFIG: ActionConfig = {
  version: 1,
  enabled: true,
  activeProfile: 'Desktop',
  profiles: [
    {
      name: 'Desktop',
      modifier: 'stadia',
      rules: [
        { id: 'play-pause', name: 'Play / pause', enabled: true, trigger: { kind: 'combo', buttons: ['a'] }, actions: [{ kind: 'media', command: 'playPause' }, TICK] },
        { id: 'next-track', name: 'Next track', enabled: true, trigger: { kind: 'combo', buttons: ['dpad-right'] }, actions: [{ kind: 'media', command: 'next' }, TICK] },
        { id: 'previous-track', name: 'Previous track', enabled: true, trigger: { kind: 'combo', buttons: ['dpad-left'] }, actions: [{ kind: 'media', command: 'previous' }, TICK] },
        { id: 'volume-up', name: 'Volume up', enabled: true, trigger: { kind: 'combo', buttons: ['dpad-up'] }, actions: [{ kind: 'keys', shortcut: 'VolumeUp' }] },
        { id: 'volume-down', name: 'Volume down', enabled: true, trigger: { kind: 'combo', buttons: ['dpad-down'] }, actions: [{ kind: 'keys', shortcut: 'VolumeDown' }] },
        { id: 'screenshot', name: 'Screenshot', enabled: true, trigger: { kind: 'combo', buttons: ['capture'] }, actions: [{ kind: 'keys', shortcut: 'Print' }, TICK] },
        { id: 'app-menu', name: 'Open app menu', enabled: true, trigger: { kind: 'combo', buttons: ['y'] }, actions: [{ kind: 'keys', shortcut: 'Super' }] },
        { id: 'terminal', name: 'Open terminal', enabled: true, trigger: { kind: 'doubleTap', button: 'x', withinMilliseconds: 400 }, actions: [{ kind: 'keys', shortcut: 'Ctrl+Alt+T' }, TICK] },
        { id: 'mic-mute', name: 'Toggle microphone', enabled: true, trigger: { kind: 'hold', button: 'assistant', milliseconds: 800 }, actions: [{ kind: 'keys', shortcut: 'MicMute' }, TICK] },
        {
          id: 'to-gaming', name: 'Switch to Gaming profile', enabled: true, trigger: { kind: 'combo', buttons: ['options'] },
          actions: [{ kind: 'switchProfile', profile: 'Gaming' }, { kind: 'notify', title: '🎮 Gaming profile', body: 'Desktop shortcuts paused. Stadia + Options to switch back.' }, { kind: 'rumble', strength: 0.6, milliseconds: 200 }],
        },
      ],
    },
    {
      name: 'Gaming',
      modifier: 'stadia',
      rules: [
        {
          id: 'to-desktop', name: 'Switch to Desktop profile', enabled: true, trigger: { kind: 'combo', buttons: ['options'] },
          actions: [{ kind: 'switchProfile', profile: 'Desktop' }, { kind: 'notify', title: '🖥️ Desktop profile', body: 'Desktop shortcuts active.' }, { kind: 'rumble', strength: 0.6, milliseconds: 200 }],
        },
      ],
    },
  ],
};
