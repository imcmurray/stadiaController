import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ABS_BRAKE, ABS_HAT0X, ABS_HAT0Y, ABS_X, ABS_Y } from './evdevCodes.ts';
import { EMPTY_VIRTUAL_INPUT, virtualInputEvents, type VirtualInputState } from './virtualInput.ts';

const ranges = new Map([
  [ABS_X, { minimum: 1, maximum: 255 }],
  [ABS_Y, { minimum: 1, maximum: 255 }],
  [ABS_BRAKE, { minimum: 0, maximum: 255 }],
]);

function state(overrides: Partial<VirtualInputState>): VirtualInputState {
  return { ...EMPTY_VIRTUAL_INPUT, ...overrides };
}

function summarize(events: ReturnType<typeof virtualInputEvents>): [number, number, number][] {
  return events.map((event) => [event.type, event.code, event.value]);
}

describe('virtualInputEvents', () => {
  it('should press and release face buttons with their evdev key codes', () => {
    const pressed = virtualInputEvents(EMPTY_VIRTUAL_INPUT, state({ buttons: ['a', 'stadia'] }), ranges, 5_000_000);
    const released = virtualInputEvents(state({ buttons: ['a', 'stadia'] }), state({ buttons: ['stadia'] }), ranges, 5_000_000);

    assert.deepEqual(summarize(pressed), [[1, 0x130, 1], [1, 0x13c, 1], [0, 0, 0]]);
    assert.deepEqual(summarize(released), [[1, 0x130, 0], [0, 0, 0]]);
  });

  it('should drive the hat switch from the d-pad buttons', () => {
    const events = virtualInputEvents(EMPTY_VIRTUAL_INPUT, state({ buttons: ['dpad-up', 'dpad-right'] }), ranges, 0);

    assert.deepEqual(summarize(events), [[3, ABS_HAT0X, 1], [3, ABS_HAT0Y, -1], [0, 0, 0]]);
  });

  it('should pull an analog trigger fully while its button is held', () => {
    const pulled = virtualInputEvents(EMPTY_VIRTUAL_INPUT, state({ buttons: ['l2'] }), ranges, 0);
    const let_go = virtualInputEvents(state({ buttons: ['l2'] }), EMPTY_VIRTUAL_INPUT, ranges, 0);

    assert.deepEqual(summarize(pulled), [[3, ABS_BRAKE, 255], [0, 0, 0]]);
    assert.deepEqual(summarize(let_go), [[3, ABS_BRAKE, 0], [0, 0, 0]]);
  });

  it('should fall back to the digital trigger key when the trigger has no analog range', () => {
    const events = virtualInputEvents(EMPTY_VIRTUAL_INPUT, state({ buttons: ['r2'] }), ranges, 0);

    assert.deepEqual(summarize(events), [[1, 0x2c2, 1], [0, 0, 0]]);
  });

  it('should convert normalized stick positions to raw axis values', () => {
    const events = virtualInputEvents(EMPTY_VIRTUAL_INPUT, state({ sticks: { left: { x: 1, y: -1 }, right: { x: 0, y: 0 } } }), ranges, 0);

    assert.deepEqual(summarize(events), [[3, ABS_X, 255], [3, ABS_Y, 1], [0, 0, 0]]);
  });

  it('should emit nothing when nothing changed', () => {
    assert.deepEqual(virtualInputEvents(state({ buttons: ['a'] }), state({ buttons: ['a'] }), ranges, 0), []);
  });

  it('should stamp every event with the given time', () => {
    const events = virtualInputEvents(EMPTY_VIRTUAL_INPUT, state({ buttons: ['a'] }), ranges, 1_700_000_123_456);

    assert.deepEqual(events.map((event) => [event.seconds, event.microseconds]), [[1_700_000, 123_456], [1_700_000, 123_456]]);
  });
});
