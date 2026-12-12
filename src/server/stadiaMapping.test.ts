import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { decodeInputReport, parseReportDescriptor } from './hidDescriptor.ts';
import { STADIA_BLUETOOTH_DESCRIPTOR_HEX } from './fixtures/stadiaBluetoothDescriptor.ts';
import { absoluteAxisRangesFromDescriptor, isStadiaInputDevice } from './stadiaMapping.ts';
import { ABS_BRAKE, ABS_GAS, ABS_HAT0X, ABS_HAT0Y, ABS_RZ, ABS_X, ABS_Y, ABS_Z } from './evdevCodes.ts';

const stadiaDescriptor = parseReportDescriptor(Uint8Array.from(Buffer.from(STADIA_BLUETOOTH_DESCRIPTOR_HEX, 'hex')));

describe('isStadiaInputDevice', () => {
  it('should match the USB vendor and product ids', () => {
    assert.equal(isStadiaInputDevice({ vendor: 0x18d1, product: 0x9400, name: 'Google LLC Stadia Controller rev. A' }), true);
  });

  it('should match a Bluetooth LE controller that reports zero ids by its name', () => {
    assert.equal(isStadiaInputDevice({ vendor: 0, product: 0, name: 'StadiaABCD-1234' }), true);
  });

  it('should not match other input devices', () => {
    assert.equal(isStadiaInputDevice({ vendor: 0x045e, product: 0x0b13, name: 'Xbox Wireless Controller' }), false);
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
