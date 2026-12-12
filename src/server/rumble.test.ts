import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { parseReportDescriptor } from './hidDescriptor.ts';
import { STADIA_BLUETOOTH_DESCRIPTOR_HEX } from './fixtures/stadiaBluetoothDescriptor.ts';
import { encodeRumbleReport, RumbleController, rumbleLayout } from './rumble.ts';

const stadiaDescriptor = parseReportDescriptor(Uint8Array.from(Buffer.from(STADIA_BLUETOOTH_DESCRIPTOR_HEX, 'hex')));

describe('rumbleLayout', () => {
  it('should find the two 16-bit actuator magnitudes in output report 5', () => {
    assert.deepEqual(rumbleLayout(stadiaDescriptor), { reportId: 5, magnitudeBits: 16, maximum: 65535 });
  });

  it('should return null for a descriptor without actuators', () => {
    assert.equal(rumbleLayout(parseReportDescriptor(Uint8Array.from([0x09, 0x30, 0x75, 0x08, 0x95, 0x01, 0x81, 0x02]))), null);
  });
});

describe('encodeRumbleReport', () => {
  it('should write the strong then weak magnitude little-endian after the report id', () => {
    const layout = { reportId: 5, magnitudeBits: 16, maximum: 65535 };

    assert.deepEqual([...encodeRumbleReport(layout, 1, 0.5)], [0x05, 0xff, 0xff, 0x00, 0x80]);
    assert.deepEqual([...encodeRumbleReport(layout, 0, 0)], [0x05, 0, 0, 0, 0]);
  });

  it('should reject magnitudes outside 0..1', () => {
    assert.throws(() => encodeRumbleReport({ reportId: 5, magnitudeBits: 16, maximum: 65535 }, 1.2, 0), /between 0 and 1/);
  });
});

describe('RumbleController', () => {
  it('should stop the motors automatically once the duration elapses', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const writes: number[][] = [];
    const controller = new RumbleController({ reportId: 5, magnitudeBits: 16, maximum: 65535 }, async (report) => {
      writes.push([...report]);
    }, () => {});

    await controller.start(1, 0, 300);
    mock.timers.tick(300);
    await controller.idle();
    mock.timers.reset();

    assert.deepEqual(writes, [[5, 0xff, 0xff, 0, 0], [5, 0, 0, 0, 0]]);
    assert.deepEqual(controller.state, { strong: 0, weak: 0, active: false });
  });

  it('should replace a running rumble and cancel its pending stop', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const writes: number[][] = [];
    const controller = new RumbleController({ reportId: 5, magnitudeBits: 16, maximum: 65535 }, async (report) => {
      writes.push([...report]);
    }, () => {});

    await controller.start(1, 1, 300);
    await controller.start(0, 1, 1000);
    mock.timers.tick(300);
    await controller.idle();

    assert.deepEqual(controller.state, { strong: 0, weak: 1, active: true });
    mock.timers.tick(700);
    await controller.idle();
    mock.timers.reset();
    assert.equal(writes.length, 3);
  });
});
