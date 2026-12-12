// 🏷️ Names for Linux evdev event types and codes (see linux/input-event-codes.h).

export const EV_SYN = 0x00;
export const EV_KEY = 0x01;
export const EV_ABS = 0x03;
export const EV_MSC = 0x04;

export const SYN_REPORT = 0;
export const SYN_DROPPED = 3;
export const MSC_SCAN = 4;

export const ABS_X = 0x00;
export const ABS_Y = 0x01;
export const ABS_Z = 0x02;
export const ABS_RX = 0x03;
export const ABS_RY = 0x04;
export const ABS_RZ = 0x05;
export const ABS_THROTTLE = 0x06;
export const ABS_RUDDER = 0x07;
export const ABS_WHEEL = 0x08;
export const ABS_GAS = 0x09;
export const ABS_BRAKE = 0x0a;
export const ABS_HAT0X = 0x10;
export const ABS_HAT0Y = 0x11;

const EVENT_TYPE_NAMES = new Map<number, string>([
  [0x00, 'EV_SYN'], [0x01, 'EV_KEY'], [0x02, 'EV_REL'], [0x03, 'EV_ABS'], [0x04, 'EV_MSC'], [0x05, 'EV_SW'],
  [0x11, 'EV_LED'], [0x12, 'EV_SND'], [0x14, 'EV_REP'], [0x15, 'EV_FF'], [0x16, 'EV_PWR'], [0x17, 'EV_FF_STATUS'],
]);

const SYN_NAMES = new Map<number, string>([[0, 'SYN_REPORT'], [1, 'SYN_CONFIG'], [2, 'SYN_MT_REPORT'], [3, 'SYN_DROPPED']]);

const MSC_NAMES = new Map<number, string>([
  [0, 'MSC_SERIAL'], [1, 'MSC_PULSELED'], [2, 'MSC_GESTURE'], [3, 'MSC_RAW'], [4, 'MSC_SCAN'], [5, 'MSC_TIMESTAMP'],
]);

const ABS_NAMES = new Map<number, string>([
  [0x00, 'ABS_X'], [0x01, 'ABS_Y'], [0x02, 'ABS_Z'], [0x03, 'ABS_RX'], [0x04, 'ABS_RY'], [0x05, 'ABS_RZ'],
  [0x06, 'ABS_THROTTLE'], [0x07, 'ABS_RUDDER'], [0x08, 'ABS_WHEEL'], [0x09, 'ABS_GAS'], [0x0a, 'ABS_BRAKE'],
  [0x10, 'ABS_HAT0X'], [0x11, 'ABS_HAT0Y'], [0x12, 'ABS_HAT1X'], [0x13, 'ABS_HAT1Y'], [0x14, 'ABS_HAT2X'],
  [0x15, 'ABS_HAT2Y'], [0x16, 'ABS_HAT3X'], [0x17, 'ABS_HAT3Y'], [0x18, 'ABS_PRESSURE'], [0x19, 'ABS_DISTANCE'],
  [0x1a, 'ABS_TILT_X'], [0x1b, 'ABS_TILT_Y'], [0x1c, 'ABS_TOOL_WIDTH'], [0x20, 'ABS_VOLUME'], [0x21, 'ABS_PROFILE'],
  [0x28, 'ABS_MISC'],
]);

const KEY_NAMES = new Map<number, string>([
  [99, 'KEY_SYSRQ'], [113, 'KEY_MUTE'], [114, 'KEY_VOLUMEDOWN'], [115, 'KEY_VOLUMEUP'], [116, 'KEY_POWER'],
  [139, 'KEY_MENU'], [143, 'KEY_WAKEUP'], [158, 'KEY_BACK'], [163, 'KEY_NEXTSONG'], [164, 'KEY_PLAYPAUSE'],
  [165, 'KEY_PREVIOUSSONG'], [166, 'KEY_STOPCD'], [167, 'KEY_RECORD'], [172, 'KEY_HOMEPAGE'], [217, 'KEY_SEARCH'],
  [0x120, 'BTN_TRIGGER'], [0x121, 'BTN_THUMB'], [0x122, 'BTN_THUMB2'], [0x123, 'BTN_TOP'], [0x124, 'BTN_TOP2'],
  [0x125, 'BTN_PINKIE'], [0x126, 'BTN_BASE'], [0x127, 'BTN_BASE2'], [0x128, 'BTN_BASE3'], [0x129, 'BTN_BASE4'],
  [0x12a, 'BTN_BASE5'], [0x12b, 'BTN_BASE6'], [0x12f, 'BTN_DEAD'],
  [0x130, 'BTN_SOUTH'], [0x131, 'BTN_EAST'], [0x132, 'BTN_C'], [0x133, 'BTN_NORTH'], [0x134, 'BTN_WEST'],
  [0x135, 'BTN_Z'], [0x136, 'BTN_TL'], [0x137, 'BTN_TR'], [0x138, 'BTN_TL2'], [0x139, 'BTN_TR2'],
  [0x13a, 'BTN_SELECT'], [0x13b, 'BTN_START'], [0x13c, 'BTN_MODE'], [0x13d, 'BTN_THUMBL'], [0x13e, 'BTN_THUMBR'],
  [0x220, 'BTN_DPAD_UP'], [0x221, 'BTN_DPAD_DOWN'], [0x222, 'BTN_DPAD_LEFT'], [0x223, 'BTN_DPAD_RIGHT'],
  [0x246, 'KEY_VOICECOMMAND'], [0x247, 'KEY_ASSISTANT'], [0x27a, 'KEY_SELECTIVE_SCREENSHOT'],
  ...Array.from({ length: 40 }, (_, index): [number, string] => [0x2c0 + index, `BTN_TRIGGER_HAPPY${index + 1}`]),
]);

function hexadecimal(value: number): string {
  return `0x${value.toString(16).padStart(2, '0')}`;
}

export function eventTypeName(type: number): string {
  return EVENT_TYPE_NAMES.get(type) ?? `EV_${hexadecimal(type)}`;
}

export function keyName(code: number): string {
  return KEY_NAMES.get(code) ?? `KEY_${hexadecimal(code)}`;
}

export function absoluteAxisName(code: number): string {
  return ABS_NAMES.get(code) ?? `ABS_${hexadecimal(code)}`;
}

export function eventCodeName(type: number, code: number): string {
  switch (type) {
    case EV_SYN:
      return SYN_NAMES.get(code) ?? `SYN_${hexadecimal(code)}`;
    case EV_KEY:
      return keyName(code);
    case EV_ABS:
      return absoluteAxisName(code);
    case EV_MSC:
      return MSC_NAMES.get(code) ?? `MSC_${hexadecimal(code)}`;
    default:
      return hexadecimal(code);
  }
}

export function miscellaneousName(code: number): string {
  return eventCodeName(EV_MSC, code);
}
