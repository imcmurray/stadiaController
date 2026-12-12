import { readdir, readFile, realpath } from 'node:fs/promises';

export interface HidIdentity {
  bus: number;
  vendor: number;
  product: number;
}

export function parseUevent(text: string): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const line of text.split('\n')) {
    if (line === '') {
      continue;
    }
    const separator = line.indexOf('=');
    if (separator === -1) {
      throw new Error(`Malformed uevent line "${line}"`);
    }
    entries[line.slice(0, separator)] = line.slice(separator + 1);
  }
  return entries;
}

export function parseHidId(value: string): HidIdentity {
  const match = /^([0-9a-f]{4}):([0-9a-f]{8}):([0-9a-f]{8})$/i.exec(value);
  if (match === null) {
    throw new Error(`Malformed HID_ID "${value}"`);
  }
  const [, bus, vendor, product] = match as unknown as [string, string, string, string];
  return { bus: Number.parseInt(bus, 16), vendor: Number.parseInt(vendor, 16), product: Number.parseInt(product, 16) };
}

// 🌳 An input device's sysfs path is <hid device>/input/inputN; the hid device also owns the hidraw node.
export function hidDeviceDirectoryForInput(sysfs: string): string {
  const match = /^(.+)\/input\/input\d+$/.exec(sysfs);
  if (match?.[1] === undefined) {
    throw new Error(`"${sysfs}" is not an input device path`);
  }
  return match[1];
}

const BUS_NAMES: Readonly<Record<number, string>> = {
  0x03: 'USB',
  0x05: 'Bluetooth',
  0x06: 'Virtual',
  0x18: 'I²C',
  0x19: 'Host',
};

export function busName(bus: number): string {
  return BUS_NAMES[bus] ?? `Bus 0x${bus.toString(16).padStart(2, '0')}`;
}

export interface HidrawNode {
  node: string;
  uevent: Record<string, string>;
  descriptor: Uint8Array;
}

export async function findHidrawForHidDirectory(hidDirectory: string): Promise<HidrawNode | null> {
  const target = await realpath(`/sys${hidDirectory}`);
  for (const node of await readdir('/sys/class/hidraw')) {
    const deviceDirectory = await realpath(`/sys/class/hidraw/${node}/device`);
    if (deviceDirectory === target) {
      return {
        node,
        uevent: parseUevent(await readFile(`${deviceDirectory}/uevent`, 'utf8')),
        descriptor: new Uint8Array(await readFile(`${deviceDirectory}/report_descriptor`)),
      };
    }
  }
  return null;
}
