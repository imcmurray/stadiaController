// 🕹️ Folds evdev events into the set of held buttons, ordered combos and normalized axes.
import type { AxisSnapshot, InputFrame, NamedInputEvent } from '../shared/protocol.ts';
import { BUTTON_LABELS } from '../shared/stadiaLayout.ts';
import {
  ABS_HAT0X, ABS_HAT0Y, EV_ABS, EV_KEY, EV_MSC, EV_SYN, MSC_SCAN, SYN_DROPPED, SYN_REPORT,
  absoluteAxisName, eventCodeName, eventTypeName, keyName,
} from './evdevCodes.ts';
import { usageName } from './hidDescriptor.ts';
import type { InputEvent } from './inputEvent.ts';
import { AXIS_ROLES, DIGITAL_TRIGGER_KEYS, KEY_TO_BUTTON, TRIGGER_PRESS_THRESHOLD, type AxisRange } from './stadiaMapping.ts';

function normalize(raw: number, range: AxisRange | undefined, kind: 'stick' | 'trigger' | 'hat' | null): number | null {
  if (kind === 'hat') {
    return raw;
  }
  if (range === undefined || range.maximum === range.minimum) {
    return null;
  }
  const fraction = (raw - range.minimum) / (range.maximum - range.minimum);
  return kind === 'stick' ? fraction * 2 - 1 : fraction;
}

function labelFor(event: InputEvent): string | null {
  if (event.type === EV_KEY) {
    const digitalTrigger = DIGITAL_TRIGGER_KEYS.get(event.code);
    if (digitalTrigger !== undefined) {
      return `${BUTTON_LABELS[digitalTrigger.button]} digital`;
    }
    const button = KEY_TO_BUTTON.get(event.code);
    return button === undefined ? null : BUTTON_LABELS[button];
  }
  if (event.type === EV_ABS) {
    return AXIS_ROLES.get(event.code)?.label ?? null;
  }
  if (event.type === EV_MSC && event.code === MSC_SCAN) {
    return usageName(event.value >>> 0);
  }
  return null;
}

export class ControllerState {
  readonly #axisRanges: ReadonlyMap<number, AxisRange>;
  readonly #heldKeys = new Set<number>();
  readonly #axes = new Map<number, number>();
  #pendingEvents: NamedInputEvent[] = [];
  #pressedInOrder: string[] = [];
  #gesture: string[] = [];
  #lastCombo: string[] | null = null;
  #lastTimestampMicroseconds = 0;

  constructor(axisRanges: ReadonlyMap<number, AxisRange>) {
    this.#axisRanges = axisRanges;
  }

  reset(): void {
    this.#heldKeys.clear();
    this.#axes.clear();
    this.#pendingEvents = [];
    this.#pressedInOrder = [];
    this.#gesture = [];
    this.#lastCombo = null;
  }

  apply(event: InputEvent, virtual = false): InputFrame | null {
    if (event.type === EV_SYN && event.code === SYN_REPORT) {
      return this.#flush(event, virtual);
    }
    this.#pendingEvents.push({
      type: eventTypeName(event.type),
      code: eventCodeName(event.type, event.code),
      value: event.value,
      label: labelFor(event),
    });
    if (event.type === EV_SYN && event.code === SYN_DROPPED) {
      this.#heldKeys.clear();
    } else if (event.type === EV_KEY) {
      if (event.value === 0) {
        this.#heldKeys.delete(event.code);
      } else {
        this.#heldKeys.add(event.code);
      }
    } else if (event.type === EV_ABS) {
      this.#axes.set(event.code, event.value);
    }
    return null;
  }

  #activeButtons(): Set<string> {
    const active = new Set<string>();
    for (const code of this.#heldKeys) {
      const digitalTrigger = DIGITAL_TRIGGER_KEYS.get(code);
      if (digitalTrigger === undefined) {
        active.add(KEY_TO_BUTTON.get(code) ?? keyName(code));
      } else if (!this.#axisRanges.has(digitalTrigger.absoluteAxis)) {
        active.add(digitalTrigger.button);
      }
    }
    const hatX = this.#axes.get(ABS_HAT0X) ?? 0;
    const hatY = this.#axes.get(ABS_HAT0Y) ?? 0;
    if (hatX < 0) active.add('dpad-left');
    if (hatX > 0) active.add('dpad-right');
    if (hatY < 0) active.add('dpad-up');
    if (hatY > 0) active.add('dpad-down');
    for (const [code, raw] of this.#axes) {
      const role = AXIS_ROLES.get(code);
      if (role?.kind === 'trigger') {
        const normalized = normalize(raw, this.#axisRanges.get(code), 'trigger');
        if (normalized !== null && normalized >= TRIGGER_PRESS_THRESHOLD) {
          active.add(role.button);
        }
      }
    }
    return active;
  }

  #axisSnapshots(): AxisSnapshot[] {
    return [...this.#axes].map(([code, raw]) => {
      const role = AXIS_ROLES.get(code);
      const range = this.#axisRanges.get(code);
      return {
        code: absoluteAxisName(code),
        control: role?.control ?? null,
        label: role?.label ?? absoluteAxisName(code),
        raw,
        minimum: range?.minimum ?? null,
        maximum: range?.maximum ?? null,
        normalized: normalize(raw, range, role?.kind ?? null),
      };
    });
  }

  // ⏩ Real events carry kernel timestamps and on-screen ones the server clock, so a frame may be
  // stamped slightly earlier than the one before it; consumers rely on time only moving forward.
  #flush(syncEvent: InputEvent, virtual: boolean): InputFrame {
    this.#lastTimestampMicroseconds = Math.max(this.#lastTimestampMicroseconds, syncEvent.seconds * 1_000_000 + syncEvent.microseconds);
    const active = this.#activeButtons();
    this.#pressedInOrder = this.#pressedInOrder.filter((button) => active.has(button));
    for (const button of active) {
      if (!this.#pressedInOrder.includes(button)) {
        this.#pressedInOrder.push(button);
      }
    }
    for (const button of this.#pressedInOrder) {
      if (!this.#gesture.includes(button)) {
        this.#gesture.push(button);
      }
    }
    if (this.#pressedInOrder.length === 0 && this.#gesture.length > 0) {
      this.#lastCombo = this.#gesture;
      this.#gesture = [];
    }
    const frame: InputFrame = {
      timestampMicroseconds: this.#lastTimestampMicroseconds,
      virtual,
      events: this.#pendingEvents,
      pressed: [...this.#pressedInOrder],
      gesture: [...this.#gesture],
      lastCombo: this.#lastCombo === null ? null : [...this.#lastCombo],
      axes: this.#axisSnapshots(),
    };
    this.#pendingEvents = [];
    return frame;
  }
}
