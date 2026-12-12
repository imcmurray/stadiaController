// 🧾 Everything the controller publishes over Bluetooth LE GATT, decoded where the format is known.
import type { BluetoothStatus } from '../shared/protocol.ts';
import { create, element } from './dom.ts';

const container = element<HTMLDivElement>('#gatt-services');
const highlights = element<HTMLDListElement>('#gatt-highlights');

const HIGHLIGHTS = [
  ['2a29', 'Manufacturer'],
  ['2a24', 'Model'],
  ['2a26', 'Firmware'],
  ['2a28', 'Software'],
  ['2a27', 'Hardware'],
  ['2a25', 'Serial number'],
  ['2a50', 'PnP ID'],
] as const;

export function renderGatt(status: BluetoothStatus | null): void {
  const gatt = status?.available === true ? status.devices[0]?.gatt ?? null : null;
  if (gatt === null) {
    highlights.replaceChildren(create('dt', undefined, 'Status'), create('dd', undefined, 'Read once the controller is connected and its services are resolved.'));
    container.replaceChildren();
    return;
  }
  const characteristics = gatt.flatMap((service) => service.characteristics);
  highlights.replaceChildren(...HIGHLIGHTS.flatMap(([short, label]) => {
    const characteristic = characteristics.find((candidate) => candidate.shortUuid === short);
    if (characteristic === undefined) return [];
    return [create('dt', undefined, label), create('dd', undefined, characteristic.decoded ?? characteristic.valueHex ?? characteristic.error ?? '—')];
  }));

  container.replaceChildren(...gatt.map((service) => {
    const details = create('details', 'gatt-service');
    const summary = create('summary', undefined, `${service.name ?? 'Unknown service'} `);
    summary.append(create('span', 'muted mono', service.uuid.slice(4, 8)));
    const table = create('table');
    const header = create('tr');
    for (const heading of ['Characteristic', 'Flags', 'Value', 'Raw']) {
      header.append(create('th', undefined, heading));
    }
    table.append(header, ...service.characteristics.map((characteristic) => {
      const row = create('tr');
      const value = characteristic.error !== null
        ? create('td', 'bad', characteristic.error)
        : create('td', undefined, characteristic.decoded ?? (characteristic.valueHex === null ? 'not readable' : '—'));
      row.append(
        create('td', undefined, `${characteristic.name ?? 'Unknown'} (${characteristic.shortUuid})`),
        create('td', 'mono', characteristic.flags.join(', ')),
        value,
        create('td', 'mono wrap', characteristic.valueHex ?? ''),
      );
      return row;
    }));
    const scroll = create('div', 'table-scroll');
    scroll.append(table);
    details.append(summary, scroll);
    return details;
  }));
}
