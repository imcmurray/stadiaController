// 🎮 Logical Stadia controller buttons shared by the server mapping and the browser diagram.

export const STADIA_BUTTONS = [
  'a', 'b', 'x', 'y',
  'l1', 'r1', 'l2', 'r2', 'l3', 'r3',
  'options', 'menu', 'stadia', 'assistant', 'capture',
  'dpad-up', 'dpad-down', 'dpad-left', 'dpad-right',
] as const;

export type StadiaButton = (typeof STADIA_BUTTONS)[number];

export const BUTTON_LABELS: Readonly<Record<StadiaButton, string>> = {
  a: 'A',
  b: 'B',
  x: 'X',
  y: 'Y',
  l1: 'L1',
  r1: 'R1',
  l2: 'L2',
  r2: 'R2',
  l3: 'L3',
  r3: 'R3',
  options: 'Options',
  menu: 'Menu',
  stadia: 'Stadia',
  assistant: 'Assistant',
  capture: 'Capture',
  'dpad-up': '↑',
  'dpad-down': '↓',
  'dpad-left': '←',
  'dpad-right': '→',
};

export function isStadiaButton(value: string): value is StadiaButton {
  return (STADIA_BUTTONS as readonly string[]).includes(value);
}

export function buttonLabel(button: string): string {
  return isStadiaButton(button) ? BUTTON_LABELS[button] : button;
}
