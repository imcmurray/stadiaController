import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseKeyboardShortcut } from './keyboardShortcut.ts';

describe('parseKeyboardShortcut', () => {
  it('should turn modifiers and a key into evdev codes in press order', () => {
    assert.deepEqual(parseKeyboardShortcut('Super+E'), { codes: [125, 18], normalized: 'Super+E' });
    assert.deepEqual(parseKeyboardShortcut('ctrl + alt + t'), { codes: [29, 56, 20], normalized: 'Ctrl+Alt+T' });
  });

  it('should understand function, navigation and media keys', () => {
    assert.deepEqual(parseKeyboardShortcut('F5').codes, [63]);
    assert.deepEqual(parseKeyboardShortcut('F24').codes, [194]);
    assert.deepEqual(parseKeyboardShortcut('Print').codes, [99]);
    assert.deepEqual(parseKeyboardShortcut('VolumeUp').codes, [115]);
    assert.deepEqual(parseKeyboardShortcut('Shift+PageDown').codes, [42, 109]);
  });

  it('should accept common aliases for the same key', () => {
    assert.deepEqual(parseKeyboardShortcut('Win+Escape').normalized, 'Super+Esc');
    assert.deepEqual(parseKeyboardShortcut('Control+Return').normalized, 'Ctrl+Enter');
  });

  it('should reject unknown keys, empty parts and repeats', () => {
    assert.throws(() => parseKeyboardShortcut('Ctrl+Banana'), /Unknown key "Banana"/);
    assert.throws(() => parseKeyboardShortcut('Ctrl++T'), /empty key/);
    assert.throws(() => parseKeyboardShortcut(''), /empty key/);
    assert.throws(() => parseKeyboardShortcut('Ctrl+Control+T'), /"Ctrl" appears twice/);
  });
});
