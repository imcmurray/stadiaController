// 🔋 Battery level and connection changes over the server's lifetime.
import type { BatteryPoint } from '../shared/protocol.ts';

export class BatteryHistory {
  readonly #capacity: number;
  #points: BatteryPoint[] = [];

  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new Error(`Battery history capacity must be a positive integer, received ${capacity}`);
    }
    this.#capacity = capacity;
  }

  get points(): BatteryPoint[] {
    return [...this.#points];
  }

  record(timeMilliseconds: number, percentage: number | null, connected: boolean): boolean {
    const last = this.#points.at(-1);
    if (last !== undefined && last.percentage === percentage && last.connected === connected) {
      return false;
    }
    this.#points.push({ timeMilliseconds, percentage, connected });
    if (this.#points.length > this.#capacity) {
      this.#points.splice(0, this.#points.length - this.#capacity);
    }
    return true;
  }
}
