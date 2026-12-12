import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decodeCharacteristic, gattLayout } from './gatt.ts';

function hex(text: string): Uint8Array {
  return Uint8Array.from(Buffer.from(text, 'hex'));
}

describe('decodeCharacteristic', () => {
  it('should decode UTF-8 string characteristics', () => {
    assert.equal(decodeCharacteristic('2a29', hex('476f6f676c65')), 'Google');
    assert.equal(decodeCharacteristic('2a24', hex('474130303330332d5553')), 'GA00303-US');
  });

  it('should decode the PnP ID into vendor source, ids and version', () => {
    assert.equal(decodeCharacteristic('2a50', hex('02d11800940001')), 'USB-IF vendor 0x18D1, product 0x9400, version 0x0100');
  });

  it('should decode HID Information flags and version', () => {
    assert.equal(decodeCharacteristic('2a4a', hex('11010002')), 'HID 1.11, country code 0, normally connectable');
  });

  it('should decode preferred connection parameters into milliseconds', () => {
    assert.equal(
      decodeCharacteristic('2a04', hex('060006000000d007')),
      'interval 7.5–7.5 ms, peripheral latency 0, supervision timeout 20000 ms',
    );
  });

  it('should decode battery level, protocol mode and report map size', () => {
    assert.equal(decodeCharacteristic('2a19', hex('5f')), '95%');
    assert.equal(decodeCharacteristic('2a4e', hex('01')), 'Report protocol');
    assert.equal(decodeCharacteristic('2a4b', new Uint8Array(185)), '185-byte HID report descriptor');
  });

  it('should return null for characteristics it does not know', () => {
    assert.equal(decodeCharacteristic('ffff', hex('0102')), null);
  });

  it('should throw when a fixed-size value has the wrong length', () => {
    assert.throws(() => decodeCharacteristic('2a50', hex('02d118')), /PnP ID must be 7 bytes, received 3/);
  });
});

describe('gattLayout', () => {
  it('should group a device\'s characteristics under their services, ordered by handle', () => {
    const device = '/org/bluez/hci0/dev_AA';
    const layout = gattLayout({
      [`${device}/service0028`]: { 'org.bluez.GattService1': { UUID: '0000180a-0000-1000-8000-00805f9b34fb' } },
      [`${device}/service0028/char002b`]: { 'org.bluez.GattCharacteristic1': { UUID: '00002a24-0000-1000-8000-00805f9b34fb', Flags: ['read'] } },
      [`${device}/service0028/char0029`]: { 'org.bluez.GattCharacteristic1': { UUID: '00002a29-0000-1000-8000-00805f9b34fb', Flags: ['read'] } },
      '/org/bluez/hci0/dev_BB/service0001': { 'org.bluez.GattService1': { UUID: '00001801-0000-1000-8000-00805f9b34fb' } },
    }, device);

    assert.deepEqual(layout, [{
      path: `${device}/service0028`,
      uuid: '0000180a-0000-1000-8000-00805f9b34fb',
      name: 'Device Information',
      characteristics: [
        { path: `${device}/service0028/char0029`, uuid: '00002a29-0000-1000-8000-00805f9b34fb', shortUuid: '2a29', name: 'Manufacturer Name', flags: ['read'] },
        { path: `${device}/service0028/char002b`, uuid: '00002a24-0000-1000-8000-00805f9b34fb', shortUuid: '2a24', name: 'Model Number', flags: ['read'] },
      ],
    }]);
  });
});
