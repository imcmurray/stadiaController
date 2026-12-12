import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MAXIMUM_RUMBLE_MILLISECONDS, parseClientMessage } from './clientMessages.ts';

describe('parseClientMessage', () => {
  it('should accept a rumble command', () => {
    assert.deepEqual(
      parseClientMessage('{"type":"rumble","strong":0.5,"weak":1,"durationMilliseconds":800}'),
      { type: 'rumble', strong: 0.5, weak: 1, durationMilliseconds: 800 },
    );
  });

  it('should accept stopRumble and refreshGatt', () => {
    assert.deepEqual(parseClientMessage('{"type":"stopRumble"}'), { type: 'stopRumble' });
    assert.deepEqual(parseClientMessage('{"type":"refreshGatt"}'), { type: 'refreshGatt' });
  });

  it('should reject magnitudes outside 0..1', () => {
    assert.throws(() => parseClientMessage('{"type":"rumble","strong":2,"weak":0,"durationMilliseconds":100}'), /strong must be a number between 0 and 1/);
  });

  it('should reject durations beyond the safety limit', () => {
    assert.throws(
      () => parseClientMessage(`{"type":"rumble","strong":1,"weak":1,"durationMilliseconds":${MAXIMUM_RUMBLE_MILLISECONDS + 1}}`),
      /durationMilliseconds must be an integer between 1 and 10000/,
    );
  });

  it('should reject unknown message types and malformed JSON', () => {
    assert.throws(() => parseClientMessage('{"type":"selfDestruct"}'), /Unknown client message type "selfDestruct"/);
    assert.throws(() => parseClientMessage('not json'), SyntaxError);
  });
});
