// 🗂️ Parser for /proc/bus/input/devices, the kernel's list of input devices and their capabilities.

export interface ProcInputDevice {
  bus: number;
  vendor: number;
  product: number;
  version: number;
  name: string;
  phys: string;
  sysfs: string;
  uniq: string;
  handlers: string[];
  bitmaps: Record<string, string>;
}

function parseIdentity(line: string): Pick<ProcInputDevice, 'bus' | 'vendor' | 'product' | 'version'> {
  const match = /^I: Bus=([0-9a-f]{4}) Vendor=([0-9a-f]{4}) Product=([0-9a-f]{4}) Version=([0-9a-f]{4})$/i.exec(line.trim());
  if (match === null) {
    throw new Error(`Malformed identity line "${line}"`);
  }
  const [, bus, vendor, product, version] = match as unknown as [string, string, string, string, string];
  return {
    bus: Number.parseInt(bus, 16),
    vendor: Number.parseInt(vendor, 16),
    product: Number.parseInt(product, 16),
    version: Number.parseInt(version, 16),
  };
}

function valueAfter(line: string, prefix: string): string {
  return line.slice(prefix.length).trim();
}

function parseBlock(block: string): ProcInputDevice {
  const lines = block.split('\n').filter((line) => line.trim() !== '');
  const identityLine = lines.find((line) => line.startsWith('I:'));
  if (identityLine === undefined) {
    throw new Error(`Input device block is missing the "I:" line:\n${block}`);
  }
  const device: ProcInputDevice = {
    ...parseIdentity(identityLine),
    name: '',
    phys: '',
    sysfs: '',
    uniq: '',
    handlers: [],
    bitmaps: {},
  };
  for (const line of lines) {
    if (line.startsWith('N: Name=')) {
      device.name = valueAfter(line, 'N: Name=').replace(/^"|"$/g, '');
    } else if (line.startsWith('P: Phys=')) {
      device.phys = valueAfter(line, 'P: Phys=');
    } else if (line.startsWith('S: Sysfs=')) {
      device.sysfs = valueAfter(line, 'S: Sysfs=');
    } else if (line.startsWith('U: Uniq=')) {
      device.uniq = valueAfter(line, 'U: Uniq=');
    } else if (line.startsWith('H: Handlers=')) {
      device.handlers = valueAfter(line, 'H: Handlers=').split(/\s+/).filter((handler) => handler !== '');
    } else if (line.startsWith('B: ')) {
      const [name, value] = valueAfter(line, 'B: ').split('=') as [string, string | undefined];
      if (value === undefined) {
        throw new Error(`Malformed bitmap line "${line}"`);
      }
      device.bitmaps[name] = value;
    }
  }
  if (device.sysfs === '') {
    throw new Error(`Input device "${device.name}" is missing its "S: Sysfs=" line`);
  }
  return device;
}

export function parseProcInputDevices(text: string): ProcInputDevice[] {
  return text
    .split(/\n\s*\n/)
    .filter((block) => block.trim() !== '')
    .map(parseBlock);
}

// 🔢 Bitmaps are space-separated 64-bit words, most significant word first.
export function decodeCapabilityBitmap(bitmap: string): number[] {
  const words = bitmap.trim().split(/\s+/).reverse();
  const codes: number[] = [];
  words.forEach((word, wordIndex) => {
    const bits = BigInt(`0x${word}`);
    for (let bit = 0; bit < 64; bit += 1) {
      if ((bits >> BigInt(bit)) & 1n) {
        codes.push(wordIndex * 64 + bit);
      }
    }
  });
  return codes;
}

export function eventNodeNames(handlers: readonly string[]): string[] {
  return handlers.filter((handler) => /^event\d+$/.test(handler));
}
