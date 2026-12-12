import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { busName, hidDeviceDirectoryForInput, parseHidId, parseUevent } from './sysfs.ts';

describe('parseUevent', () => {
  it('should parse KEY=VALUE lines into a record', () => {
    const uevent = 'DRIVER=hid-generic\nHID_ID=0005:000018D1:00009400\nHID_NAME=Stadia8ABC-1234\nHID_UNIQ=\n';

    assert.deepEqual(parseUevent(uevent), {
      DRIVER: 'hid-generic',
      HID_ID: '0005:000018D1:00009400',
      HID_NAME: 'Stadia8ABC-1234',
      HID_UNIQ: '',
    });
  });

  it('should throw on a line without an equals sign', () => {
    assert.throws(() => parseUevent('DRIVER=x\ngarbage\n'), /Malformed uevent line "garbage"/);
  });
});

describe('parseHidId', () => {
  it('should split bus, vendor and product', () => {
    assert.deepEqual(parseHidId('0005:000018D1:00009400'), { bus: 5, vendor: 0x18d1, product: 0x9400 });
  });

  it('should throw on an unexpected format', () => {
    assert.throws(() => parseHidId('18d1:9400'), /Malformed HID_ID/);
  });
});

describe('hidDeviceDirectoryForInput', () => {
  it('should strip the trailing input/inputN segments', () => {
    assert.equal(
      hidDeviceDirectoryForInput('/devices/virtual/misc/uhid/0005:18D1:9400.0009/input/input30'),
      '/devices/virtual/misc/uhid/0005:18D1:9400.0009',
    );
  });

  it('should throw for a path that is not an input device', () => {
    assert.throws(() => hidDeviceDirectoryForInput('/devices/platform/foo'), /not an input device path/);
  });
});

describe('busName', () => {
  it('should name Bluetooth and USB buses', () => {
    assert.equal(busName(0x05), 'Bluetooth');
    assert.equal(busName(0x03), 'USB');
  });

  it('should fall back to the hexadecimal bus number', () => {
    assert.equal(busName(0x42), 'Bus 0x42');
  });
});
