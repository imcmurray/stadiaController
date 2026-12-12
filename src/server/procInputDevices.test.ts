import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decodeCapabilityBitmap, eventNodeNames, parseProcInputDevices } from './procInputDevices.ts';

const sample = `I: Bus=0019 Vendor=0000 Product=0001 Version=0000
N: Name="Power Button"
P: Phys=PNP0C0C/button/input0
S: Sysfs=/devices/platform/PNP0C0C:00/input/input1
U: Uniq=
H: Handlers=kbd event1
B: PROP=0
B: EV=3
B: KEY=8000 10000000000000 0

I: Bus=0005 Vendor=18d1 Product=9400 Version=0100
N: Name="Stadia8ABC-1234"
P: Phys=00:11:22:33:44:55
S: Sysfs=/devices/virtual/misc/uhid/0005:18D1:9400.0009/input/input30
U: Uniq=aa:bb:cc:dd:ee:ff
H: Handlers=event23 js0
B: PROP=0
B: EV=1b
B: KEY=7fff000000000000 0 0 0 0
B: ABS=30627
B: MSC=10

`;

describe('parseProcInputDevices', () => {
  it('should parse every device block with identity, names, handlers and bitmaps', () => {
    const devices = parseProcInputDevices(sample);

    assert.deepEqual(devices[1], {
      bus: 0x0005,
      vendor: 0x18d1,
      product: 0x9400,
      version: 0x0100,
      name: 'Stadia8ABC-1234',
      phys: '00:11:22:33:44:55',
      sysfs: '/devices/virtual/misc/uhid/0005:18D1:9400.0009/input/input30',
      uniq: 'aa:bb:cc:dd:ee:ff',
      handlers: ['event23', 'js0'],
      bitmaps: { PROP: '0', EV: '1b', KEY: '7fff000000000000 0 0 0 0', ABS: '30627', MSC: '10' },
    });
    assert.equal(devices.length, 2);
  });

  it('should throw when a block is missing its identity line', () => {
    assert.throws(() => parseProcInputDevices('N: Name="Broken"\nS: Sysfs=/x\n'), /missing the "I:" line/);
  });
});

describe('decodeCapabilityBitmap', () => {
  it('should list set bits across 64-bit words written most significant first', () => {
    assert.deepEqual(decodeCapabilityBitmap('8000 10000000000000 0'), [116, 143]);
  });

  it('should decode a single word bitmap', () => {
    assert.deepEqual(decodeCapabilityBitmap('1b'), [0, 1, 3, 4]);
  });

  it('should return no codes for a zero bitmap', () => {
    assert.deepEqual(decodeCapabilityBitmap('0'), []);
  });
});

describe('eventNodeNames', () => {
  it('should keep only evdev handlers', () => {
    assert.deepEqual(eventNodeNames(['kbd', 'event23', 'js0']), ['event23']);
  });
});
