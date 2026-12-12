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

  it('should accept saving an action configuration and running a rule', () => {
    assert.deepEqual(parseClientMessage('{"type":"saveActionConfig","config":{"version":1}}'), { type: 'saveActionConfig', config: { version: 1 } });
    assert.deepEqual(parseClientMessage('{"type":"runRule","ruleId":"play-pause"}'), { type: 'runRule', ruleId: 'play-pause' });
  });

  it('should reject a save without a configuration object and a run without a rule id', () => {
    assert.throws(() => parseClientMessage('{"type":"saveActionConfig","config":[]}'), /config must be an object/);
    assert.throws(() => parseClientMessage('{"type":"runRule","ruleId":""}'), /ruleId must be a non-empty string/);
  });

  it('should accept on-screen controller input', () => {
    const message = '{"type":"virtualInput","buttons":["stadia","a"],"sticks":{"left":{"x":0.5,"y":-1},"right":{"x":0,"y":0}}}';

    assert.deepEqual(parseClientMessage(message), {
      type: 'virtualInput',
      buttons: ['stadia', 'a'],
      sticks: { left: { x: 0.5, y: -1 }, right: { x: 0, y: 0 } },
    });
  });

  it('should reject on-screen input with unknown buttons or out-of-range sticks', () => {
    assert.throws(() => parseClientMessage('{"type":"virtualInput","buttons":["turbo"],"sticks":{"left":{"x":0,"y":0},"right":{"x":0,"y":0}}}'), /buttons\[0\] "turbo" is not a Stadia button/);
    assert.throws(() => parseClientMessage('{"type":"virtualInput","buttons":[],"sticks":{"left":{"x":2,"y":0},"right":{"x":0,"y":0}}}'), /sticks.left.x must be a number between -1 and 1/);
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
