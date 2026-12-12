import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { bluetoothStatusFromManagedObjects, isStadiaBluetoothDevice } from './bluetoothStatus.ts';

describe('isStadiaBluetoothDevice', () => {
  it('should match by advertised name', () => {
    assert.equal(isStadiaBluetoothDevice('Stadia8ABC-1234', null), true);
  });

  it('should match by Google Stadia modalias even when unnamed', () => {
    assert.equal(isStadiaBluetoothDevice(null, 'usb:v18D1p9400d0100'), true);
  });

  it('should not match other devices', () => {
    assert.equal(isStadiaBluetoothDevice('onn.Party SPK LG', 'bluetooth:v000Fp1200d1436'), false);
  });
});

describe('bluetoothStatusFromManagedObjects', () => {
  it('should report adapters and only Stadia devices with battery and named services', () => {
    const status = bluetoothStatusFromManagedObjects({
      '/org/bluez/hci0': {
        'org.bluez.Adapter1': { Address: '00:11:22:33:44:55', Name: 'laptop', Powered: true, Discovering: false },
      },
      '/org/bluez/hci0/dev_F4_4E_FD_D0_01_C9': {
        'org.bluez.Device1': { Address: 'F4:4E:FD:D0:01:C9', Name: 'onn.Party SPK LG', Paired: true, Trusted: true, Connected: false },
      },
      '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF': {
        'org.bluez.Device1': {
          Address: 'AA:BB:CC:DD:EE:FF', AddressType: 'public', Name: 'Stadia8ABC-1234', Alias: 'Stadia8ABC-1234',
          Paired: true, Bonded: true, Trusted: true, Connected: true, ServicesResolved: true, RSSI: -48,
          Icon: 'input-gaming', Appearance: 964, Modalias: 'usb:v18D1p9400d0100',
          UUIDs: ['00001812-0000-1000-8000-00805f9b34fb', '0000feed-0000-1000-8000-00805f9b34fb'],
        },
        'org.bluez.Battery1': { Percentage: 87 },
      },
    }, new Map());

    assert.deepEqual(status, {
      available: true,
      adapters: [{ objectPath: '/org/bluez/hci0', address: '00:11:22:33:44:55', name: 'laptop', powered: true, discovering: false }],
      devices: [{
        objectPath: '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF',
        address: 'AA:BB:CC:DD:EE:FF',
        addressType: 'public',
        name: 'Stadia8ABC-1234',
        alias: 'Stadia8ABC-1234',
        paired: true,
        bonded: true,
        trusted: true,
        connected: true,
        servicesResolved: true,
        rssi: -48,
        txPower: null,
        icon: 'input-gaming',
        deviceClass: null,
        appearance: 964,
        modalias: 'usb:v18D1p9400d0100',
        batteryPercentage: 87,
        services: [
          { uuid: '00001812-0000-1000-8000-00805f9b34fb', name: 'Human Interface Device' },
          { uuid: '0000feed-0000-1000-8000-00805f9b34fb', name: null },
        ],
        gatt: null,
      }],
    });
  });

  it('should throw when a device is missing its address', () => {
    assert.throws(
      () => bluetoothStatusFromManagedObjects({ '/org/bluez/hci0/dev_X': { 'org.bluez.Device1': { Name: 'Stadia' } } }, new Map()),
      /Address must be a string/,
    );
  });
});
