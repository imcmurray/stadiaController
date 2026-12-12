// ⌨️ Parses shortcuts like "Ctrl+Alt+T" into Linux key codes (linux/input-event-codes.h).

export interface KeyboardShortcut {
  codes: number[];
  normalized: string;
}

const LETTER_CODES: Record<string, number> = {
  Q: 16, W: 17, E: 18, R: 19, T: 20, Y: 21, U: 22, I: 23, O: 24, P: 25,
  A: 30, S: 31, D: 32, F: 33, G: 34, H: 35, J: 36, K: 37, L: 38,
  Z: 44, X: 45, C: 46, V: 47, B: 48, N: 49, M: 50,
};

// 🏷️ Canonical name → code. Aliases below map alternative spellings onto these names.
const NAMED_KEYS: Record<string, number> = {
  Esc: 1, Minus: 12, Equal: 13, Backspace: 14, Tab: 15, LeftBrace: 26, RightBrace: 27, Enter: 28,
  Ctrl: 29, Semicolon: 39, Apostrophe: 40, Grave: 41, Shift: 42, Backslash: 43, Comma: 51, Dot: 52,
  Slash: 53, RightShift: 54, Alt: 56, Space: 57, CapsLock: 58, NumLock: 69, ScrollLock: 70,
  RightCtrl: 97, Print: 99, AltGr: 100, Home: 102, Up: 103, PageUp: 104, Left: 105, Right: 106,
  End: 107, Down: 108, PageDown: 109, Insert: 110, Delete: 111, Mute: 113, VolumeDown: 114,
  VolumeUp: 115, Power: 116, Pause: 119, Super: 125, RightSuper: 126, Menu: 127, Calculator: 140,
  Sleep: 142, Mail: 155, Back: 158, Forward: 159, NextSong: 163, PlayPause: 164, PreviousSong: 165,
  StopMedia: 166, HomePage: 172, Refresh: 173, Search: 217, BrightnessDown: 224, BrightnessUp: 225,
  MicMute: 248,
};

const ALIASES: Record<string, string> = {
  control: 'Ctrl', escape: 'Esc', return: 'Enter', win: 'Super', windows: 'Super', meta: 'Super',
  cmd: 'Super', option: 'Alt', del: 'Delete', ins: 'Insert', pgup: 'PageUp', pgdn: 'PageDown',
  printscreen: 'Print', sysrq: 'Print', prtsc: 'Print', period: 'Dot', backtick: 'Grave',
  next: 'NextSong', previous: 'PreviousSong', prev: 'PreviousSong', stop: 'StopMedia', play: 'PlayPause',
  arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right', spacebar: 'Space',
};

function functionKeyCode(number: number): number | null {
  if (number >= 1 && number <= 10) return 58 + number;
  if (number === 11) return 87;
  if (number === 12) return 88;
  if (number >= 13 && number <= 24) return 170 + number;
  return null;
}

function resolveKey(part: string): { name: string; code: number } {
  const upper = part.toUpperCase();
  const letter = LETTER_CODES[upper];
  if (letter !== undefined) {
    return { name: upper, code: letter };
  }
  if (/^[0-9]$/.test(part)) {
    return { name: part, code: part === '0' ? 11 : Number(part) + 1 };
  }
  const functionMatch = /^F(\d{1,2})$/i.exec(part);
  const functionCode = functionMatch === null ? null : functionKeyCode(Number(functionMatch[1]));
  if (functionCode !== null) {
    return { name: `F${Number(functionMatch?.[1])}`, code: functionCode };
  }
  const lower = part.toLowerCase();
  const canonical = ALIASES[lower] ?? Object.keys(NAMED_KEYS).find((name) => name.toLowerCase() === lower);
  if (canonical === undefined) {
    throw new Error(`Unknown key "${part}"`);
  }
  return { name: canonical, code: NAMED_KEYS[canonical] as number };
}

export function parseKeyboardShortcut(shortcut: string): KeyboardShortcut {
  const parts = shortcut.split('+').map((part) => part.trim());
  if (parts.some((part) => part === '')) {
    throw new Error(`Shortcut "${shortcut}" has an empty key`);
  }
  const keys = parts.map(resolveKey);
  const seen = new Set<string>();
  for (const key of keys) {
    if (seen.has(key.name)) {
      throw new Error(`Shortcut "${shortcut}": "${key.name}" appears twice`);
    }
    seen.add(key.name);
  }
  return { codes: keys.map((key) => key.code), normalized: keys.map((key) => key.name).join('+') };
}
