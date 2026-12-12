import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ButtonTimingTracker } from './buttonTiming.ts';

describe('ButtonTimingTracker', () => {
  it('should measure hold durations per button', () => {
    const tracker = new ButtonTimingTracker();

    tracker.update(['a'], 1000);
    tracker.update([], 1250);
    tracker.update(['a'], 2000);
    tracker.update([], 2750);

    assert.deepEqual(tracker.stats(3000), [
      { button: 'a', presses: 2, held: false, currentHoldMilliseconds: null, lastHoldMilliseconds: 750, averageHoldMilliseconds: 500, longestHoldMilliseconds: 750, peakTapsPerSecond: 2 },
    ]);
  });

  it('should report a button that is still held with its running duration', () => {
    const tracker = new ButtonTimingTracker();

    tracker.update(['l1'], 1000);

    assert.deepEqual(tracker.stats(1400)[0], {
      button: 'l1', presses: 1, held: true, currentHoldMilliseconds: 400, lastHoldMilliseconds: null,
      averageHoldMilliseconds: null, longestHoldMilliseconds: null, peakTapsPerSecond: 1,
    });
  });

  it('should count the most presses inside any one-second window', () => {
    const tracker = new ButtonTimingTracker();

    for (const time of [0, 100, 200, 300, 2000]) {
      tracker.update(['b'], time);
      tracker.update([], time + 50);
    }

    assert.equal(tracker.stats(3000)[0]?.peakTapsPerSecond, 4);
  });

  it('should list the most recently pressed button first', () => {
    const tracker = new ButtonTimingTracker();

    tracker.update(['a'], 0);
    tracker.update(['a', 'b'], 100);

    assert.deepEqual(tracker.stats(200).map((stat) => stat.button), ['b', 'a']);
  });

  it('should reject time going backwards', () => {
    const tracker = new ButtonTimingTracker();
    tracker.update(['a'], 1000);

    assert.throws(() => tracker.update([], 900), /went backwards/);
  });
});
