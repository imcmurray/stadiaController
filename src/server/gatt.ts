// 🧾 Names and decoders for the Bluetooth LE GATT services a Stadia controller exposes.
import type { PlainManagedObjects } from './bluetoothStatus.ts';

export interface GattCharacteristicLocation {
  path: string;
  uuid: string;
  shortUuid: string;
  name: string | null;
  flags: string[];
}

export interface GattServiceLocation {
  path: string;
  uuid: string;
  name: string | null;
  characteristics: GattCharacteristicLocation[];
}

const SERVICE_NAMES = new Map<string, string>([
  ['1800', 'Generic Access'],
  ['1801', 'Generic Attribute'],
  ['180a', 'Device Information'],
  ['180f', 'Battery'],
  ['1812', 'Human Interface Device'],
]);

const CHARACTERISTIC_NAMES = new Map<string, string>([
  ['2a00', 'Device Name'],
  ['2a01', 'Appearance'],
  ['2a04', 'Preferred Connection Parameters'],
  ['2a05', 'Service Changed'],
  ['2a19', 'Battery Level'],
  ['2a23', 'System ID'],
  ['2a24', 'Model Number'],
  ['2a25', 'Serial Number'],
  ['2a26', 'Firmware Revision'],
  ['2a27', 'Hardware Revision'],
  ['2a28', 'Software Revision'],
  ['2a29', 'Manufacturer Name'],
  ['2a4a', 'HID Information'],
  ['2a4b', 'Report Map'],
  ['2a4c', 'HID Control Point'],
  ['2a4d', 'Report'],
  ['2a4e', 'Protocol Mode'],
  ['2a50', 'PnP ID'],
  ['2aa6', 'Central Address Resolution'],
]);

const STRING_CHARACTERISTICS = new Set(['2a00', '2a24', '2a25', '2a26', '2a27', '2a28', '2a29']);

// 🔤 Bluetooth SIG base UUIDs look like 0000XXXX-0000-1000-8000-00805f9b34fb.
export function shortUuid(uuid: string): string {
  return uuid.slice(4, 8).toLowerCase();
}

function requireLength(bytes: Uint8Array, length: number, name: string): DataView {
  if (bytes.length !== length) {
    throw new Error(`${name} must be ${length} bytes, received ${bytes.length}`);
  }
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function hexadecimal(value: number, width: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(width, '0')}`;
}

export function decodeCharacteristic(short: string, bytes: Uint8Array): string | null {
  if (STRING_CHARACTERISTICS.has(short)) {
    return new TextDecoder().decode(bytes).replace(/\0+$/, '');
  }
  switch (short) {
    case '2a01': {
      const value = requireLength(bytes, 2, 'Appearance').getUint16(0, true);
      return value === 0x03c4 ? 'Gamepad (0x03C4)' : `${value === 0 ? 'Unknown' : 'Category'} (${hexadecimal(value, 4)})`;
    }
    case '2a04': {
      const view = requireLength(bytes, 8, 'Preferred Connection Parameters');
      const minimum = view.getUint16(0, true) * 1.25;
      const maximum = view.getUint16(2, true) * 1.25;
      return `interval ${minimum}–${maximum} ms, peripheral latency ${view.getUint16(4, true)}, supervision timeout ${view.getUint16(6, true) * 10} ms`;
    }
    case '2a19':
      return `${requireLength(bytes, 1, 'Battery Level').getUint8(0)}%`;
    case '2a23':
      requireLength(bytes, 8, 'System ID');
      return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join(':').toUpperCase();
    case '2a4a': {
      const view = requireLength(bytes, 4, 'HID Information');
      const version = view.getUint16(0, true);
      const flags = view.getUint8(3);
      const flagNames = [flags & 0x01 ? 'remote wake' : null, flags & 0x02 ? 'normally connectable' : null].filter((name) => name !== null);
      return `HID ${version >> 8}.${(version & 0xff).toString(16).padStart(2, '0')}, country code ${view.getUint8(2)}, ${flagNames.length === 0 ? 'no flags' : flagNames.join(', ')}`;
    }
    case '2a4b':
      return `${bytes.length}-byte HID report descriptor`;
    case '2a4e': {
      const mode = requireLength(bytes, 1, 'Protocol Mode').getUint8(0);
      return mode === 0 ? 'Boot protocol' : mode === 1 ? 'Report protocol' : `Unknown mode ${mode}`;
    }
    case '2a50': {
      const view = requireLength(bytes, 7, 'PnP ID');
      const source = view.getUint8(0);
      const sourceName = source === 1 ? 'Bluetooth SIG' : source === 2 ? 'USB-IF' : `Source ${source}`;
      return `${sourceName} vendor ${hexadecimal(view.getUint16(1, true), 4)}, product ${hexadecimal(view.getUint16(3, true), 4)}, version ${hexadecimal(view.getUint16(5, true), 4)}`;
    }
    case '2aa6':
      return requireLength(bytes, 1, 'Central Address Resolution').getUint8(0) === 1 ? 'supported' : 'not supported';
    default:
      return null;
  }
}

function stringProperty(properties: Record<string, unknown>, key: string, path: string): string {
  const value = properties[key];
  if (typeof value !== 'string') {
    throw new Error(`${path} ${key} must be a string, received ${typeof value}`);
  }
  return value;
}

export function gattLayout(objects: PlainManagedObjects, devicePath: string): GattServiceLocation[] {
  const services: GattServiceLocation[] = [];
  const entries = Object.entries(objects).sort(([first], [second]) => first.localeCompare(second));
  for (const [path, interfaces] of entries) {
    const service = interfaces['org.bluez.GattService1'];
    if (service === undefined || !path.startsWith(`${devicePath}/`)) {
      continue;
    }
    const uuid = stringProperty(service, 'UUID', path);
    services.push({
      path,
      uuid,
      name: SERVICE_NAMES.get(shortUuid(uuid)) ?? null,
      characteristics: entries
        .filter(([childPath, childInterfaces]) => childPath.startsWith(`${path}/`) && childInterfaces['org.bluez.GattCharacteristic1'] !== undefined)
        .map(([childPath, childInterfaces]) => {
          const characteristic = childInterfaces['org.bluez.GattCharacteristic1'] as Record<string, unknown>;
          const characteristicUuid = stringProperty(characteristic, 'UUID', childPath);
          const flags = characteristic['Flags'];
          return {
            path: childPath,
            uuid: characteristicUuid,
            shortUuid: shortUuid(characteristicUuid),
            name: CHARACTERISTIC_NAMES.get(shortUuid(characteristicUuid)) ?? null,
            flags: Array.isArray(flags) ? flags.map(String) : [],
          };
        }),
    });
  }
  return services;
}
