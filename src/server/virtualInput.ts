// 🖱️ Turns the on-screen controller's state into the same evdev events a real Stadia controller
// produces, so live view, combos, timing and actions treat both identically.
import type { StadiaButton } from '../shared/stadiaLayout.ts';
import { ABS_BRAKE, ABS_GAS, ABS_HAT0X, ABS_HAT0Y, ABS_RZ, ABS_X, ABS_Y, ABS_Z, EV_ABS, EV_KEY, EV_SYN, SYN_REPORT } from './evdevCodes.ts';
import type { InputEvent } from './inputEvent.ts';
import { KEY_TO_BUTTON, type AxisRange } from './stadiaMapping.ts';

export interface StickPosition {
  x: number;
  y: number;
}

export interface VirtualInputState {
  buttons: StadiaButton[];
  sticks: { left: StickPosition; right: StickPosition };
}

export const EMPTY_VIRTUAL_INPUT: VirtualInputState = {
  buttons: [],
  sticks: { left: { x: 0, y: 0 }, right: { x: 0, y: 0 } },
};

const BUTTON_TO_KEY = new Map<StadiaButton, number>([...KEY_TO_BUTTON].map(([code, button]) => [button, code]));
const TRIGGERS: { button: StadiaButton; axis: number; digitalKey: number }[] = [
  { button: 'l2', axis: ABS_BRAKE, digitalKey: 0x2c3 },
  { button: 'r2', axis: ABS_GAS, digitalKey: 0x2c2 },
];
const STICK_AXES: { stick: 'left' | 'right'; component: 'x' | 'y'; axis: number }[] = [
  { stick: 'left', component: 'x', axis: ABS_X },
  { stick: 'left', component: 'y', axis: ABS_Y },
  { stick: 'right', component: 'x', axis: ABS_Z },
  { stick: 'right', component: 'y', axis: ABS_RZ },
];

function hat(buttons: readonly StadiaButton[], negative: StadiaButton, positive: StadiaButton): number {
  return (buttons.includes(positive) ? 1 : 0) - (buttons.includes(negative) ? 1 : 0);
}

function stickRaw(normalized: number, range: AxisRange): number {
  return Math.round(range.minimum + ((normalized + 1) / 2) * (range.maximum - range.minimum));
}

export function virtualInputEvents(
  previous: VirtualInputState,
  next: VirtualInputState,
  ranges: ReadonlyMap<number, AxisRange>,
  timeMicroseconds: number,
): InputEvent[] {
  const seconds = Math.floor(timeMicroseconds / 1_000_000);
  const microseconds = timeMicroseconds % 1_000_000;
  const events: InputEvent[] = [];
  const emit = (type: number, code: number, value: number) => events.push({ seconds, microseconds, type, code, value });
  const analogTrigger = new Map(TRIGGERS.map((trigger) => [trigger.button, ranges.get(trigger.axis)]));

  const keyFor = (button: StadiaButton): number | undefined => {
    const trigger = TRIGGERS.find((candidate) => candidate.button === button);
    if (trigger !== undefined) {
      return analogTrigger.get(button) === undefined ? trigger.digitalKey : undefined;
    }
    return BUTTON_TO_KEY.get(button);
  };
  for (const button of previous.buttons) {
    const code = keyFor(button);
    if (code !== undefined && !next.buttons.includes(button)) emit(EV_KEY, code, 0);
  }
  for (const button of next.buttons) {
    const code = keyFor(button);
    if (code !== undefined && !previous.buttons.includes(button)) emit(EV_KEY, code, 1);
  }

  for (const [axis, negative, positive] of [[ABS_HAT0X, 'dpad-left', 'dpad-right'], [ABS_HAT0Y, 'dpad-up', 'dpad-down']] as const) {
    const before = hat(previous.buttons, negative, positive);
    const after = hat(next.buttons, negative, positive);
    if (before !== after) emit(EV_ABS, axis, after);
  }

  for (const trigger of TRIGGERS) {
    const range = analogTrigger.get(trigger.button);
    const before = previous.buttons.includes(trigger.button);
    const after = next.buttons.includes(trigger.button);
    if (range !== undefined && before !== after) emit(EV_ABS, trigger.axis, after ? range.maximum : range.minimum);
  }

  for (const { stick, component, axis } of STICK_AXES) {
    const range = ranges.get(axis);
    const before = previous.sticks[stick][component];
    const after = next.sticks[stick][component];
    if (range !== undefined && before !== after) emit(EV_ABS, axis, stickRaw(after, range));
  }

  if (events.length > 0) emit(EV_SYN, SYN_REPORT, 0);
  return events;
}
