import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decodeInputReport, parseReportDescriptor, usageName } from './hidDescriptor.ts';

// 🎮 A small gamepad: report 3 holds 4 buttons + 4 padding bits, a hat switch + 4 padding bits,
// then X/Y sticks (1..255) and a brake trigger (0..255).
const gamepadDescriptor = Uint8Array.from([
  0x05, 0x01, 0x09, 0x05, 0xa1, 0x01,
  0x85, 0x03,
  0x05, 0x09, 0x19, 0x01, 0x29, 0x04, 0x15, 0x00, 0x25, 0x01, 0x75, 0x01, 0x95, 0x04, 0x81, 0x02,
  0x95, 0x04, 0x81, 0x01,
  0x05, 0x01, 0x09, 0x39, 0x15, 0x00, 0x25, 0x07, 0x75, 0x04, 0x95, 0x01, 0x81, 0x42,
  0x75, 0x04, 0x95, 0x01, 0x81, 0x01,
  0x09, 0x30, 0x09, 0x31, 0x15, 0x01, 0x26, 0xff, 0x00, 0x75, 0x08, 0x95, 0x02, 0x81, 0x02,
  0x05, 0x02, 0x09, 0xc5, 0x15, 0x00, 0x26, 0xff, 0x00, 0x75, 0x08, 0x95, 0x01, 0x81, 0x02,
  0xc0,
]);

describe('parseReportDescriptor', () => {
  it('should produce one input field per main item with resolved usages and ranges', () => {
    const parsed = parseReportDescriptor(gamepadDescriptor);

    assert.equal(parsed.usesReportIds, true);
    assert.deepEqual(
      parsed.inputFields.map((field) => ({
        reportId: field.reportId,
        usages: field.usages,
        logicalMinimum: field.logicalMinimum,
        logicalMaximum: field.logicalMaximum,
        reportSize: field.reportSize,
        reportCount: field.reportCount,
        bitOffset: field.bitOffset,
        isConstant: field.isConstant,
        isVariable: field.isVariable,
      })),
      [
        { reportId: 3, usages: [0x90001, 0x90002, 0x90003, 0x90004], logicalMinimum: 0, logicalMaximum: 1, reportSize: 1, reportCount: 4, bitOffset: 0, isConstant: false, isVariable: true },
        { reportId: 3, usages: [], logicalMinimum: 0, logicalMaximum: 1, reportSize: 1, reportCount: 4, bitOffset: 4, isConstant: true, isVariable: false },
        { reportId: 3, usages: [0x10039], logicalMinimum: 0, logicalMaximum: 7, reportSize: 4, reportCount: 1, bitOffset: 8, isConstant: false, isVariable: true },
        { reportId: 3, usages: [], logicalMinimum: 0, logicalMaximum: 7, reportSize: 4, reportCount: 1, bitOffset: 12, isConstant: true, isVariable: false },
        { reportId: 3, usages: [0x10030, 0x10031], logicalMinimum: 1, logicalMaximum: 255, reportSize: 8, reportCount: 2, bitOffset: 16, isConstant: false, isVariable: true },
        { reportId: 3, usages: [0x200c5], logicalMinimum: 0, logicalMaximum: 255, reportSize: 8, reportCount: 1, bitOffset: 32, isConstant: false, isVariable: true },
      ],
    );
  });

  it('should describe items with collection nesting depth', () => {
    const parsed = parseReportDescriptor(gamepadDescriptor);

    assert.deepEqual(parsed.items.slice(0, 4).map((item) => [item.depth, item.description]), [
      [0, 'Usage Page (Generic Desktop)'],
      [0, 'Usage (Game Pad)'],
      [0, 'Collection (Application)'],
      [1, 'Report ID (3)'],
    ]);
    assert.deepEqual(parsed.items.at(-1)?.description, 'End Collection');
    assert.equal(parsed.items.at(-1)?.depth, 0);
  });

  it('should interpret a negative logical minimum as signed', () => {
    const parsed = parseReportDescriptor(Uint8Array.from([0x09, 0x30, 0x15, 0x81, 0x25, 0x7f, 0x75, 0x08, 0x95, 0x01, 0x81, 0x02]));

    assert.equal(parsed.inputFields[0]?.logicalMinimum, -127);
    assert.equal(parsed.inputFields[0]?.logicalMaximum, 127);
  });

  it('should throw when a short item runs past the end of the descriptor', () => {
    assert.throws(() => parseReportDescriptor(Uint8Array.from([0x26, 0xff])), /truncated at byte 0/);
  });
});

describe('decodeInputReport', () => {
  it('should decode buttons, hat and axes from a report', () => {
    const parsed = parseReportDescriptor(gamepadDescriptor);

    const decoded = decodeInputReport(parsed, Uint8Array.from([0x03, 0b0000_0101, 0x02, 0x80, 0x01, 0xff]));

    assert.deepEqual(decoded, {
      reportId: 3,
      values: [
        { usage: 'Button 1', value: 1 },
        { usage: 'Button 2', value: 0 },
        { usage: 'Button 3', value: 1 },
        { usage: 'Button 4', value: 0 },
        { usage: 'Hat Switch', value: 2 },
        { usage: 'X', value: 128 },
        { usage: 'Y', value: 1 },
        { usage: 'Brake', value: 255 },
      ],
    });
  });

  it('should throw for a report id the descriptor never declared', () => {
    const parsed = parseReportDescriptor(gamepadDescriptor);

    assert.throws(() => decodeInputReport(parsed, Uint8Array.from([0x07, 0x00])), /Report ID 7 is not described/);
  });
});

describe('usageName', () => {
  it('should name known usages and fall back to hexadecimal', () => {
    assert.equal(usageName(0x10032), 'Z');
    assert.equal(usageName(0xc0223), 'AC Home');
    assert.equal(usageName(0x9000f), 'Button 15');
    assert.equal(usageName(0xff000021), 'Page 0xFF00 Usage 0x21');
  });
});
