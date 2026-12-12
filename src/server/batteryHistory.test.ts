import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BatteryHistory } from './batteryHistory.ts';

describe('BatteryHistory', () => {
  it('should record a point only when the level or connection changes', () => {
    const history = new BatteryHistory(100);

    assert.equal(history.record(1000, 96, true), true);
    assert.equal(history.record(2000, 96, true), false);
    assert.equal(history.record(3000, 95, true), true);
    assert.equal(history.record(4000, null, false), true);

    assert.deepEqual(history.points, [
      { timeMilliseconds: 1000, percentage: 96, connected: true },
      { timeMilliseconds: 3000, percentage: 95, connected: true },
      { timeMilliseconds: 4000, percentage: null, connected: false },
    ]);
  });

  it('should drop the oldest points beyond its capacity', () => {
    const history = new BatteryHistory(2);

    history.record(1, 90, true);
    history.record(2, 89, true);
    history.record(3, 88, true);

    assert.deepEqual(history.points.map((point) => point.percentage), [89, 88]);
  });

  it('should reject a non-positive capacity', () => {
    assert.throws(() => new BatteryHistory(0), /capacity must be a positive integer/);
  });
});
