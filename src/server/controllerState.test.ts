import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ControllerState } from './controllerState.ts';
import type { InputEvent } from './inputEvent.ts';

const ABS_X = 0;
const ABS_BRAKE = 10;
const ABS_HAT0X = 0x10;
const ABS_HAT0Y = 0x11;
const BTN_SOUTH = 0x130;
const BTN_TL = 0x136;
const BTN_TR = 0x137;

function key(code: number, value: number): InputEvent {
  return { seconds: 10, microseconds: 0, type: 1, code, value };
}
function abs(code: number, value: number): InputEvent {
  return { seconds: 10, microseconds: 0, type: 3, code, value };
}
const sync: InputEvent = { seconds: 10, microseconds: 500, type: 0, code: 0, value: 0 };

function createState(): ControllerState {
  return new ControllerState(new Map([
    [ABS_X, { minimum: 1, maximum: 255 }],
    [ABS_BRAKE, { minimum: 0, maximum: 255 }],
  ]));
}

function applyAll(state: ControllerState, events: InputEvent[]) {
  return events.map((event) => state.apply(event)).filter((frame) => frame !== null);
}

describe('ControllerState', () => {
  it('should only emit a frame when a SYN_REPORT arrives', () => {
    const state = createState();

    assert.equal(state.apply(key(BTN_SOUTH, 1)), null);
    const frame = state.apply(sync);

    assert.deepEqual(frame?.pressed, ['a']);
    assert.deepEqual(frame?.events, [{ type: 'EV_KEY', code: 'BTN_SOUTH', value: 1, label: 'A' }]);
    assert.equal(frame?.timestampMicroseconds, 10_000_500);
  });

  it('should list held buttons in the order they were pressed', () => {
    const state = createState();

    const frames = applyAll(state, [key(BTN_TR, 1), sync, key(BTN_TL, 1), sync, key(BTN_SOUTH, 1), sync]);

    assert.deepEqual(frames.at(-1)?.pressed, ['r1', 'l1', 'a']);
  });

  it('should report the whole gesture as the last combo once everything is released', () => {
    const state = createState();

    const frames = applyAll(state, [
      key(BTN_TL, 1), sync,
      key(BTN_SOUTH, 1), sync,
      key(BTN_TL, 0), sync,
      key(BTN_SOUTH, 0), sync,
    ]);

    assert.deepEqual(frames[2]?.gesture, ['l1', 'a']);
    assert.equal(frames[2]?.lastCombo, null);
    assert.deepEqual(frames[3]?.pressed, []);
    assert.deepEqual(frames[3]?.gesture, []);
    assert.deepEqual(frames[3]?.lastCombo, ['l1', 'a']);
  });

  it('should turn hat switch values into d-pad buttons', () => {
    const state = createState();

    const frames = applyAll(state, [abs(ABS_HAT0X, -1), abs(ABS_HAT0Y, 1), sync]);

    assert.deepEqual(frames[0]?.pressed, ['dpad-left', 'dpad-down']);
  });

  it('should normalize sticks to -1..1 and triggers to 0..1 and treat a half-pulled trigger as pressed', () => {
    const state = createState();

    const frames = applyAll(state, [abs(ABS_X, 255), abs(ABS_BRAKE, 128), sync]);

    assert.deepEqual(frames[0]?.axes, [
      { code: 'ABS_X', control: 'left-x', label: 'Left stick X', raw: 255, minimum: 1, maximum: 255, normalized: 1 },
      { code: 'ABS_BRAKE', control: 'l2', label: 'L2 trigger', raw: 128, minimum: 0, maximum: 255, normalized: 128 / 255 },
    ]);
    assert.deepEqual(frames[0]?.pressed, ['l2']);
  });

  it('should hold a trigger only once its analog value passes half of its range', () => {
    const state = createState();

    const frames = applyAll(state, [abs(ABS_BRAKE, 127), sync, abs(ABS_BRAKE, 128), sync]);

    assert.deepEqual(frames.map((frame) => frame.pressed), [[], ['l2']]);
  });

  it('should ignore the early digital trigger bit for holding when the trigger is analog, but label it', () => {
    const state = createState();

    const frames = applyAll(state, [abs(ABS_BRAKE, 63), key(0x2c3, 1), sync]);

    assert.deepEqual(frames[0]?.pressed, []);
    assert.deepEqual(frames[0]?.events[1], { type: 'EV_KEY', code: 'BTN_TRIGGER_HAPPY4', value: 1, label: 'L2 digital' });
  });

  it('should fall back to the digital trigger bit when the trigger has no analog range (HAPPY3 is R2)', () => {
    const state = createState();

    const frames = applyAll(state, [key(0x2c2, 1), sync]);

    assert.deepEqual(frames[0]?.pressed, ['r2']);
  });

  it('should never let frame time go backwards when real and on-screen input interleave', () => {
    const state = createState();

    const later = state.apply({ ...sync, seconds: 20 });
    const earlier = state.apply({ ...sync, seconds: 19 });

    assert.equal(later?.timestampMicroseconds, 20_000_500);
    assert.equal(earlier?.timestampMicroseconds, 20_000_500);
  });

  it('should mark frames built from on-screen input', () => {
    const state = createState();

    assert.equal(state.apply(sync, true)?.virtual, true);
    assert.equal(state.apply(sync)?.virtual, false);
  });

  it('should name unmapped keys by their evdev code', () => {
    const state = createState();

    const frames = applyAll(state, [key(0x2c7, 1), sync]);

    assert.deepEqual(frames[0]?.pressed, ['BTN_TRIGGER_HAPPY8']);
  });

  it('should forget all held input when told the controller is gone', () => {
    const state = createState();
    applyAll(state, [key(BTN_SOUTH, 1), sync]);

    state.reset();
    const frames = applyAll(state, [sync]);

    assert.deepEqual(frames[0]?.pressed, []);
    assert.equal(frames[0]?.lastCombo, null);
  });
});
