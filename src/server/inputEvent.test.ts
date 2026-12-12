import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { INPUT_EVENT_BYTE_LENGTH, InputEventDecoder, type InputEvent } from './inputEvent.ts';

function encodeInputEvent(event: InputEvent): Buffer {
  const buffer = Buffer.alloc(INPUT_EVENT_BYTE_LENGTH);
  buffer.writeBigInt64LE(BigInt(event.seconds), 0);
  buffer.writeBigInt64LE(BigInt(event.microseconds), 8);
  buffer.writeUInt16LE(event.type, 16);
  buffer.writeUInt16LE(event.code, 18);
  buffer.writeInt32LE(event.value, 20);
  return buffer;
}

const pressSouth: InputEvent = { seconds: 1_700_000_000, microseconds: 123_456, type: 1, code: 0x130, value: 1 };
const leftStickNegative: InputEvent = { seconds: 1_700_000_000, microseconds: 123_457, type: 3, code: 0, value: -42 };
const synReport: InputEvent = { seconds: 1_700_000_000, microseconds: 123_458, type: 0, code: 0, value: 0 };

describe('InputEventDecoder', () => {
  it('should decode every complete 24-byte event in a chunk', () => {
    const decoder = new InputEventDecoder();

    const events = decoder.push(Buffer.concat([encodeInputEvent(pressSouth), encodeInputEvent(leftStickNegative)]));

    assert.deepEqual(events, [pressSouth, leftStickNegative]);
  });

  it('should hold a partial event until the rest of its bytes arrive', () => {
    const decoder = new InputEventDecoder();
    const bytes = Buffer.concat([encodeInputEvent(pressSouth), encodeInputEvent(synReport)]);

    const firstEvents = decoder.push(bytes.subarray(0, 30));
    const secondEvents = decoder.push(bytes.subarray(30));

    assert.deepEqual(firstEvents, [pressSouth]);
    assert.deepEqual(secondEvents, [synReport]);
  });

  it('should return no events for an empty chunk', () => {
    const decoder = new InputEventDecoder();

    assert.deepEqual(decoder.push(Buffer.alloc(0)), []);
  });
});
