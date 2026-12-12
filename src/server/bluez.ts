// 🔵 Reads adapter and device state from BlueZ over the system D-Bus.
import dbus from 'dbus-next';
import type { BluetoothStatus, GattCharacteristicView, GattServiceView } from '../shared/protocol.ts';
import { bluetoothStatusFromManagedObjects, type PlainManagedObjects } from './bluetoothStatus.ts';
import { decodeCharacteristic, gattLayout, type GattCharacteristicLocation } from './gatt.ts';

type VariantManagedObjects = Record<string, Record<string, Record<string, dbus.Variant>>>;

function unwrap(objects: VariantManagedObjects): PlainManagedObjects {
  const plain: PlainManagedObjects = {};
  for (const [objectPath, interfaces] of Object.entries(objects)) {
    plain[objectPath] = {};
    for (const [interfaceName, properties] of Object.entries(interfaces)) {
      plain[objectPath][interfaceName] = Object.fromEntries(
        Object.entries(properties).map(([key, variant]) => [key, variant.value]),
      );
    }
  }
  return plain;
}

export class BluezClient {
  readonly #bus: dbus.MessageBus;
  #manager: dbus.ClientInterface | null = null;
  readonly #gattByDevice = new Map<string, GattServiceView[]>();

  constructor() {
    this.#bus = dbus.systemBus();
  }

  async #objectManager(): Promise<dbus.ClientInterface> {
    if (this.#manager === null) {
      const root = await this.#bus.getProxyObject('org.bluez', '/');
      this.#manager = root.getInterface('org.freedesktop.DBus.ObjectManager');
    }
    return this.#manager;
  }

  // 🚧 Service boundary: a stopped bluetoothd is a status to show, not a crash.
  async status(): Promise<BluetoothStatus> {
    try {
      const manager = await this.#objectManager();
      const getManagedObjects = manager['GetManagedObjects'];
      if (getManagedObjects === undefined) {
        throw new Error('BlueZ ObjectManager does not expose GetManagedObjects');
      }
      const objects = unwrap((await getManagedObjects.call(manager)) as VariantManagedObjects);
      const status = bluetoothStatusFromManagedObjects(objects, this.#gattByDevice);
      if (!status.available) {
        return status;
      }
      for (const device of status.devices) {
        if (!device.connected) {
          this.#gattByDevice.delete(device.objectPath);
        } else if (device.servicesResolved === true && !this.#gattByDevice.has(device.objectPath)) {
          this.#gattByDevice.set(device.objectPath, await this.#readGatt(objects, device.objectPath));
        }
      }
      return bluetoothStatusFromManagedObjects(objects, this.#gattByDevice);
    } catch (error) {
      this.#manager = null;
      return { available: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  refreshGatt(): void {
    this.#gattByDevice.clear();
  }

  async #readGatt(objects: PlainManagedObjects, devicePath: string): Promise<GattServiceView[]> {
    const services: GattServiceView[] = [];
    for (const service of gattLayout(objects, devicePath)) {
      const characteristics: GattCharacteristicView[] = [];
      for (const characteristic of service.characteristics) {
        characteristics.push(await this.#readCharacteristic(characteristic));
      }
      services.push({ uuid: service.uuid, name: service.name, characteristics });
    }
    return services;
  }

  // 🚧 One unreadable characteristic (e.g. ATT "insufficient authorization") should not hide the rest.
  async #readCharacteristic(location: GattCharacteristicLocation): Promise<GattCharacteristicView> {
    const view: GattCharacteristicView = {
      uuid: location.uuid, shortUuid: location.shortUuid, name: location.name, flags: location.flags,
      valueHex: null, decoded: null, error: null,
    };
    if (!location.flags.includes('read')) {
      return view;
    }
    try {
      const proxy = await this.#bus.getProxyObject('org.bluez', location.path);
      const characteristic = proxy.getInterface('org.bluez.GattCharacteristic1');
      const readValue = characteristic['ReadValue'];
      if (readValue === undefined) {
        throw new Error('GattCharacteristic1 does not expose ReadValue');
      }
      const bytes = Uint8Array.from((await readValue.call(characteristic, {})) as Buffer);
      view.valueHex = Buffer.from(bytes).toString('hex').replace(/(..)(?!$)/g, '$1 ').toUpperCase();
      view.decoded = decodeCharacteristic(location.shortUuid, bytes);
    } catch (error) {
      view.error = error instanceof Error ? error.message : String(error);
    }
    return view;
  }

  disconnect(): void {
    this.#bus.disconnect();
  }
}
