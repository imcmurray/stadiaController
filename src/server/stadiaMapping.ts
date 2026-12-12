// 🎯 How the kernel's evdev codes for a Stadia controller map onto its physical buttons and axes.
import type { AxisControl } from '../shared/protocol.ts';
import type { StadiaButton } from '../shared/stadiaLayout.ts';
import {
  ABS_BRAKE, ABS_GAS, ABS_HAT0X, ABS_HAT0Y, ABS_RUDDER, ABS_RX, ABS_RY, ABS_RZ, ABS_THROTTLE, ABS_WHEEL, ABS_X, ABS_Y, ABS_Z,
} from './evdevCodes.ts';
import type { ParsedDescriptor } from './hidDescriptor.ts';

export const STADIA_VENDOR_ID = 0x18d1;
export const STADIA_PRODUCT_ID = 0x9400;

// 🔢 hid-input turns HID Button N into BTN_GAMEPAD + N - 1 (N ≤ 16) or BTN_TRIGGER_HAPPY + N - 17.
// The Stadia report orders its buttons A, B, -, X, Y, -, L1, R1, ..., so X is BTN_NORTH and Y is BTN_WEST.
export const KEY_TO_BUTTON: ReadonlyMap<number, StadiaButton> = new Map<number, StadiaButton>([
  [0x130, 'a'],
  [0x131, 'b'],
  [0x133, 'x'],
  [0x134, 'y'],
  [0x136, 'l1'],
  [0x137, 'r1'],
  [0x13a, 'options'],
  [0x13b, 'menu'],
  [0x13c, 'stadia'],
  [0x13d, 'l3'],
  [0x13e, 'r3'],
  [0x2c0, 'assistant'],
  [0x2c1, 'capture'],
]);

export interface DigitalTrigger {
  button: StadiaButton;
  absoluteAxis: number;
}

// 🎚️ Digital trigger bits: the Stadia sets HAPPY3/HAPPY4 once a trigger passes about 25% travel.
// They only count as holding the trigger when there is no analog axis to apply the half-way threshold to.
export const DIGITAL_TRIGGER_KEYS: ReadonlyMap<number, DigitalTrigger> = new Map<number, DigitalTrigger>([
  [0x138, { button: 'l2', absoluteAxis: ABS_BRAKE }],
  [0x139, { button: 'r2', absoluteAxis: ABS_GAS }],
  [0x2c2, { button: 'r2', absoluteAxis: ABS_GAS }],
  [0x2c3, { button: 'l2', absoluteAxis: ABS_BRAKE }],
]);

// 📛 Over Bluetooth LE, BlueZ creates the HID device before reading the PnP ID, so vendor and product are 0.
// 🔌 Only input devices created by a HID device (…/<bus>:<vendor>:<product>.<instance>/input/inputN) count,
// so virtual uinput devices such as our own actions keyboard never match by name.
const HID_BACKED_INPUT = /\/[0-9A-F]{4}:[0-9A-F]{4}:[0-9A-F]{4}\.[0-9A-F]{4}\/input\/input\d+$/i;

export function isStadiaInputDevice(device: { vendor: number; product: number; name: string; sysfs: string }): boolean {
  if (!HID_BACKED_INPUT.test(device.sysfs)) {
    return false;
  }
  return (device.vendor === STADIA_VENDOR_ID && device.product === STADIA_PRODUCT_ID) || device.name.startsWith('Stadia');
}

export type AxisRole =
  | { kind: 'stick'; control: AxisControl; label: string }
  | { kind: 'trigger'; control: AxisControl; label: string; button: StadiaButton }
  | { kind: 'hat'; control: AxisControl; label: string };

export const AXIS_ROLES: ReadonlyMap<number, AxisRole> = new Map<number, AxisRole>([
  [ABS_X, { kind: 'stick', control: 'left-x', label: 'Left stick X' }],
  [ABS_Y, { kind: 'stick', control: 'left-y', label: 'Left stick Y' }],
  [ABS_Z, { kind: 'stick', control: 'right-x', label: 'Right stick X' }],
  [ABS_RZ, { kind: 'stick', control: 'right-y', label: 'Right stick Y' }],
  [ABS_BRAKE, { kind: 'trigger', control: 'l2', label: 'L2 trigger', button: 'l2' }],
  [ABS_GAS, { kind: 'trigger', control: 'r2', label: 'R2 trigger', button: 'r2' }],
  [ABS_HAT0X, { kind: 'hat', control: 'dpad-x', label: 'D-pad X' }],
  [ABS_HAT0Y, { kind: 'hat', control: 'dpad-y', label: 'D-pad Y' }],
]);

export const TRIGGER_PRESS_THRESHOLD = 0.5;

// 🎚️ Axis ranges from the Stadia's own report descriptor, used for on-screen input while no controller is connected.
export const DEFAULT_STADIA_AXIS_RANGES: ReadonlyMap<number, { minimum: number; maximum: number }> = new Map([
  [ABS_HAT0X, { minimum: -1, maximum: 1 }],
  [ABS_HAT0Y, { minimum: -1, maximum: 1 }],
  [ABS_X, { minimum: 1, maximum: 255 }],
  [ABS_Y, { minimum: 1, maximum: 255 }],
  [ABS_Z, { minimum: 1, maximum: 255 }],
  [ABS_RZ, { minimum: 1, maximum: 255 }],
  [ABS_BRAKE, { minimum: 0, maximum: 255 }],
  [ABS_GAS, { minimum: 0, maximum: 255 }],
]);

export interface AxisRange {
  minimum: number;
  maximum: number;
}

// 🔁 Mirrors drivers/hid/hid-input.c: which HID usage becomes which ABS_* code.
const USAGE_TO_ABSOLUTE_AXIS = new Map<number, number>([
  [0x10030, ABS_X], [0x10031, ABS_Y], [0x10032, ABS_Z], [0x10033, ABS_RX], [0x10034, ABS_RY], [0x10035, ABS_RZ],
  [0x10036, ABS_THROTTLE], [0x10037, ABS_RUDDER], [0x10038, ABS_WHEEL],
  [0x200ba, ABS_RUDDER], [0x200bb, ABS_THROTTLE], [0x200c4, ABS_GAS], [0x200c5, ABS_BRAKE],
]);
const HAT_SWITCH_USAGE = 0x10039;

export function absoluteAxisRangesFromDescriptor(parsed: ParsedDescriptor): Map<number, AxisRange> {
  const ranges = new Map<number, AxisRange>();
  for (const field of parsed.inputFields) {
    if (field.isConstant || !field.isVariable) {
      continue;
    }
    for (let index = 0; index < field.reportCount; index += 1) {
      const usage = field.usages[index] ?? field.usages.at(-1);
      if (usage === HAT_SWITCH_USAGE) {
        ranges.set(ABS_HAT0X, { minimum: -1, maximum: 1 });
        ranges.set(ABS_HAT0Y, { minimum: -1, maximum: 1 });
        continue;
      }
      const code = usage === undefined ? undefined : USAGE_TO_ABSOLUTE_AXIS.get(usage);
      if (code !== undefined && !ranges.has(code)) {
        ranges.set(code, { minimum: field.logicalMinimum, maximum: field.logicalMaximum });
      }
    }
  }
  return ranges;
}
