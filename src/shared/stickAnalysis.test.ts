import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SECTOR_COUNT, StickAnalyzer } from './stickAnalysis.ts';

function sweepCircle(analyzer: StickAnalyzer, radius: number, startMilliseconds: number): void {
  for (let step = 0; step < SECTOR_COUNT * 2; step += 1) {
    const angle = (step / (SECTOR_COUNT * 2)) * Math.PI * 2;
    analyzer.add(Math.cos(angle) * radius, Math.sin(angle) * radius, startMilliseconds + step);
  }
}

describe('StickAnalyzer', () => {
  it('should report full coverage and the average outer reach after a full circle', () => {
    const analyzer = new StickAnalyzer();

    sweepCircle(analyzer, 0.98, 0);

    assert.equal(analyzer.coverage, 1);
    assert.ok(Math.abs((analyzer.averageReach ?? 0) - 0.98) < 1e-9);
  });

  it('should withhold the average reach until most directions have been visited', () => {
    const analyzer = new StickAnalyzer();

    analyzer.add(1, 0, 0);

    assert.equal(analyzer.coverage, 1 / SECTOR_COUNT);
    assert.equal(analyzer.averageReach, null);
  });

  it('should measure the resting offset once the stick has been still near center', () => {
    const analyzer = new StickAnalyzer();
    analyzer.add(0.6, 0, 0);
    analyzer.add(0.03, -0.04, 100);

    assert.equal(analyzer.restingOffset(200), null);
    assert.deepEqual(analyzer.restingOffset(400), { x: 0.03, y: -0.04, distance: 0.05 });
  });

  it('should keep only the recent trail', () => {
    const analyzer = new StickAnalyzer(1000);
    analyzer.add(0.1, 0, 0);
    analyzer.add(0.2, 0, 900);
    analyzer.add(0.3, 0, 1500);

    assert.deepEqual(analyzer.trail(1600).map((point) => point.x), [0.2, 0.3]);
  });

  it('should forget everything on reset', () => {
    const analyzer = new StickAnalyzer();
    sweepCircle(analyzer, 1, 0);

    analyzer.reset();

    assert.equal(analyzer.coverage, 0);
    assert.deepEqual(analyzer.trail(10_000), []);
  });
});
