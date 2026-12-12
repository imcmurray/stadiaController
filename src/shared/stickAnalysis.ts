// 🎯 Tracks how far a stick reaches in every direction and where it settles when released.

export const SECTOR_COUNT = 72;
const MINIMUM_SAMPLE_MAGNITUDE = 0.05;
const REACHED_SECTOR_MAGNITUDE = 0.5;
const COVERAGE_FOR_AVERAGE = 0.9;
const REST_MAGNITUDE = 0.3;
const REST_SETTLE_MILLISECONDS = 250;

export interface StickPoint {
  x: number;
  y: number;
  timeMilliseconds: number;
}

export interface RestingOffset {
  x: number;
  y: number;
  distance: number;
}

export class StickAnalyzer {
  readonly #trailMilliseconds: number;
  #reach: number[] = new Array<number>(SECTOR_COUNT).fill(0);
  #trail: StickPoint[] = [];
  #restingOffset: RestingOffset | null = null;

  constructor(trailMilliseconds = 1500) {
    this.#trailMilliseconds = trailMilliseconds;
  }

  add(x: number, y: number, timeMilliseconds: number): void {
    this.#trail.push({ x, y, timeMilliseconds });
    this.#trimTrail(timeMilliseconds);
    const magnitude = Math.hypot(x, y);
    if (magnitude < MINIMUM_SAMPLE_MAGNITUDE) {
      return;
    }
    const sector = Math.floor(((Math.atan2(y, x) + Math.PI) / (Math.PI * 2)) * SECTOR_COUNT) % SECTOR_COUNT;
    this.#reach[sector] = Math.max(this.#reach[sector] ?? 0, magnitude);
  }

  #trimTrail(nowMilliseconds: number): void {
    const cutoff = nowMilliseconds - this.#trailMilliseconds;
    while ((this.#trail[0]?.timeMilliseconds ?? cutoff) < cutoff && this.#trail.length > 1) {
      this.#trail.shift();
    }
  }

  get envelope(): number[] {
    return [...this.#reach];
  }

  get coverage(): number {
    return this.#reach.filter((reach) => reach >= REACHED_SECTOR_MAGNITUDE).length / SECTOR_COUNT;
  }

  get averageReach(): number | null {
    if (this.coverage < COVERAGE_FOR_AVERAGE) {
      return null;
    }
    const reached = this.#reach.filter((reach) => reach >= REACHED_SECTOR_MAGNITUDE);
    return reached.reduce((sum, reach) => sum + reach, 0) / reached.length;
  }

  restingOffset(nowMilliseconds: number): RestingOffset | null {
    const latest = this.#trail.at(-1);
    if (latest !== undefined && nowMilliseconds - latest.timeMilliseconds >= REST_SETTLE_MILLISECONDS) {
      const distance = Math.hypot(latest.x, latest.y);
      if (distance < REST_MAGNITUDE) {
        this.#restingOffset = { x: latest.x, y: latest.y, distance: Math.round(distance * 1e6) / 1e6 };
      }
    }
    return this.#restingOffset;
  }

  trail(nowMilliseconds: number): StickPoint[] {
    const cutoff = nowMilliseconds - this.#trailMilliseconds;
    return this.#trail.filter((point) => point.timeMilliseconds >= cutoff);
  }

  reset(): void {
    this.#reach = new Array<number>(SECTOR_COUNT).fill(0);
    this.#trail = [];
    this.#restingOffset = null;
  }
}
