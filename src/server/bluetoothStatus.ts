// 📶 Converts BlueZ's D-Bus object tree into the adapter and Stadia device status the UI shows.
import type { BluetoothAdapter, BluetoothDevice, BluetoothService, BluetoothStatus, GattServiceView } from '../shared/protocol.ts';

export type PlainProperties = Record<string, unknown>;
export type PlainManagedObjects = Record<string, Record<string, PlainProperties>>;

const SERVICE_NAMES = new Map<string, string>([
  ['00001800', 'Generic Access'],
  ['00001801', 'Generic Attribute'],
  ['0000180a', 'Device Information'],
  ['0000180f', 'Battery'],
  ['00001812', 'Human Interface Device'],
  ['00001124', 'Human Interface Device (Classic)'],
  ['00001200', 'PnP Information'],
  ['0000fe2c', 'Google Fast Pair'],
]);

export function isStadiaBluetoothDevice(name: string | null, modalias: string | null): boolean {
  return (name?.startsWith('Stadia') ?? false) || (modalias?.toLowerCase().includes('v18d1p9400') ?? false);
}

function requiredString(properties: PlainProperties, key: string, objectPath: string): string {
  const value = properties[key];
  if (typeof value !== 'string') {
    throw new Error(`${objectPath} ${key} must be a string, received ${typeof value}`);
  }
  return value;
}

function optionalString(properties: PlainProperties, key: string): string | null {
  const value = properties[key];
  return typeof value === 'string' ? value : null;
}

function optionalNumber(properties: PlainProperties, key: string): number | null {
  const value = properties[key];
  return typeof value === 'number' ? value : null;
}

function optionalBoolean(properties: PlainProperties, key: string): boolean | null {
  const value = properties[key];
  return typeof value === 'boolean' ? value : null;
}

function services(properties: PlainProperties): BluetoothService[] {
  const uuids = properties['UUIDs'];
  if (!Array.isArray(uuids)) {
    return [];
  }
  return uuids.map((uuid: unknown) => {
    if (typeof uuid !== 'string') {
      throw new Error(`Bluetooth service UUID must be a string, received ${typeof uuid}`);
    }
    return { uuid, name: SERVICE_NAMES.get(uuid.slice(0, 8).toLowerCase()) ?? null };
  });
}

export function bluetoothStatusFromManagedObjects(
  objects: PlainManagedObjects,
  gattByDevice: ReadonlyMap<string, GattServiceView[]>,
): BluetoothStatus {
  const adapters: BluetoothAdapter[] = [];
  const devices: BluetoothDevice[] = [];
  for (const [objectPath, interfaces] of Object.entries(objects)) {
    const adapter = interfaces['org.bluez.Adapter1'];
    if (adapter !== undefined) {
      adapters.push({
        objectPath,
        address: requiredString(adapter, 'Address', objectPath),
        name: optionalString(adapter, 'Name'),
        powered: optionalBoolean(adapter, 'Powered') ?? false,
        discovering: optionalBoolean(adapter, 'Discovering') ?? false,
      });
    }
    const device = interfaces['org.bluez.Device1'];
    if (device === undefined) {
      continue;
    }
    const name = optionalString(device, 'Name');
    const modalias = optionalString(device, 'Modalias');
    if (!isStadiaBluetoothDevice(name, modalias)) {
      continue;
    }
    devices.push({
      objectPath,
      address: requiredString(device, 'Address', objectPath),
      addressType: optionalString(device, 'AddressType'),
      name,
      alias: optionalString(device, 'Alias'),
      paired: optionalBoolean(device, 'Paired') ?? false,
      bonded: optionalBoolean(device, 'Bonded'),
      trusted: optionalBoolean(device, 'Trusted') ?? false,
      connected: optionalBoolean(device, 'Connected') ?? false,
      servicesResolved: optionalBoolean(device, 'ServicesResolved'),
      rssi: optionalNumber(device, 'RSSI'),
      txPower: optionalNumber(device, 'TxPower'),
      icon: optionalString(device, 'Icon'),
      deviceClass: optionalNumber(device, 'Class'),
      appearance: optionalNumber(device, 'Appearance'),
      modalias,
      batteryPercentage: optionalNumber(interfaces['org.bluez.Battery1'] ?? {}, 'Percentage'),
      services: services(device),
      gatt: gattByDevice.get(objectPath) ?? null,
    });
  }
  return { available: true, adapters, devices };
}
