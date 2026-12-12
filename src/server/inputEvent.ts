import { Buffer } from 'node:buffer';

// 🧱 struct input_event on 64-bit Linux: timeval (2 × 8 bytes), type (u16), code (u16), value (s32).
export const INPUT_EVENT_BYTE_LENGTH = 24;

export interface InputEvent {
  seconds: number;
  microseconds: number;
  type: number;
  code: number;
  value: number;
}

export function decodeInputEvent(buffer: Buffer, offset: number): InputEvent {
  return {
    seconds: Number(buffer.readBigInt64LE(offset)),
    microseconds: Number(buffer.readBigInt64LE(offset + 8)),
    type: buffer.readUInt16LE(offset + 16),
    code: buffer.readUInt16LE(offset + 18),
    value: buffer.readInt32LE(offset + 20),
  };
}

export class InputEventDecoder {
  #remainder: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): InputEvent[] {
    const data = this.#remainder.length === 0 ? chunk : Buffer.concat([this.#remainder, chunk]);
    const completeLength = data.length - (data.length % INPUT_EVENT_BYTE_LENGTH);
    const events: InputEvent[] = [];
    for (let offset = 0; offset < completeLength; offset += INPUT_EVENT_BYTE_LENGTH) {
      events.push(decodeInputEvent(data, offset));
    }
    this.#remainder = Buffer.from(data.subarray(completeLength));
    return events;
  }
}
