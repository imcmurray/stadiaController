import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { decodeInputReport, parseReportDescriptor } from './hidDescriptor.ts';
import { STADIA_BLUETOOTH_DESCRIPTOR_HEX } from './fixtures/stadiaBluetoothDescriptor.ts';
import { absoluteAxisRangesFromDescriptor, DEFAULT_STADIA_AXIS_RANGES, isStadiaInputDevice } from './stadiaMapping.ts';
import { ABS_BRAKE, ABS_GAS, ABS_HAT0X, ABS_HAT0Y, ABS_RZ, ABS_X, ABS_Y, ABS_Z } from './evdevCodes.ts';

const stadiaDescriptor = parseReportDescriptor(Uint8Array.from(Buffer.from(STADIA_BLUETOOTH_DESCRIPTOR_HEX, 'hex')));

describe('isStadiaInputDevice', () => {
  const usbSysfs = '/devices/pci0000:00/0000:00:14.0/usb3/3-1/3-1:1.0/0003:18D1:9400.0002/input/input9';
  const bluetoothSysfs = '/devices/virtual/misc/uhid/0005:0000:0000.0004/input/input21';

  it('should match the USB vendor and product ids', () => {
    assert.equal(isStadiaInputDevice({ vendor: 0x18d1, product: 0x9400, name: 'Google LLC Stadia Controller rev. A', sysfs: usbSysfs }), true);
  });

  it('should match a Bluetooth LE controller that reports zero ids by its name', () => {
    assert.equal(isStadiaInputDevice({ vendor: 0, product: 0, name: 'StadiaABCD-1234', sysfs: bluetoothSysfs }), true);
  });

  it('should not match a virtual (uinput) device whose name merely starts with Stadia', () => {
    assert.equal(isStadiaInputDevice({ vendor: 0, product: 0, name: 'Stadia Controller Actions Keyboard', sysfs: '/devices/virtual/input/input25' }), false);
  });

  it('should not match other input devices', () => {
    assert.equal(isStadiaInputDevice({ vendor: 0x045e, product: 0x0b13, name: 'Xbox Wireless Controller', sysfs: '/devices/virtual/misc/uhid/0005:045E:0B13.0001/input/input3' }), false);
  });
});

describe('real Stadia Bluetooth descriptor', () => {
  it('should yield stick, trigger and hat ranges for every axis the kernel exposes', () => {
    const ranges = absoluteAxisRangesFromDescriptor(stadiaDescriptor);

    assert.deepEqual(Object.fromEntries(ranges), {
      [ABS_HAT0X]: { minimum: -1, maximum: 1 },
      [ABS_HAT0Y]: { minimum: -1, maximum: 1 },
      [ABS_X]: { minimum: 1, maximum: 255 },
      [ABS_Y]: { minimum: 1, maximum: 255 },
      [ABS_Z]: { minimum: 1, maximum: 255 },
      [ABS_RZ]: { minimum: 1, maximum: 255 },
      [ABS_BRAKE]: { minimum: 0, maximum: 255 },
      [ABS_GAS]: { minimum: 0, maximum: 255 },
    });
  });

  it('should agree with the default ranges used while no controller is connected', () => {
    assert.deepEqual(Object.fromEntries(DEFAULT_STADIA_AXIS_RANGES), Object.fromEntries(absoluteAxisRangesFromDescriptor(stadiaDescriptor)));
  });

  it('should decode a report with centered sticks, a released hat, one button and a full right trigger', () => {
    const report = Uint8Array.from([0x03, 0x08, 0x01, 0x00, 0x80, 0x80, 0x80, 0x80, 0x00, 0xff, 0x00]);

    const decoded = decodeInputReport(stadiaDescriptor, report);

    assert.deepEqual(decoded.values.filter((value) => value.value !== 0), [
      { usage: 'Hat Switch', value: 8 },
      { usage: 'Button 18', value: 1 },
      { usage: 'X', value: 128 },
      { usage: 'Y', value: 128 },
      { usage: 'Z', value: 128 },
      { usage: 'Rz', value: 128 },
      { usage: 'Accelerator', value: 255 },
    ]);
    assert.equal(decoded.values.length, 25);
  });
});
