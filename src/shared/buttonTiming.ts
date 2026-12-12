// ⏱️ Hold durations and tap rates per button, fed from the held-button list of each input frame.

export interface ButtonStat {
  button: string;
  presses: number;
  held: boolean;
  currentHoldMilliseconds: number | null;
  lastHoldMilliseconds: number | null;
  averageHoldMilliseconds: number | null;
  longestHoldMilliseconds: number | null;
  peakTapsPerSecond: number;
}

interface ButtonRecord {
  presses: number;
  pressedAt: number | null;
  lastPressAt: number;
  holds: number[];
  recentPresses: number[];
  peakTapsPerSecond: number;
}

const TAP_WINDOW_MILLISECONDS = 1000;

export class ButtonTimingTracker {
  #records = new Map<string, ButtonRecord>();
  #lastTime: number | null = null;

  update(pressed: readonly string[], timeMilliseconds: number): void {
    if (this.#lastTime !== null && timeMilliseconds < this.#lastTime) {
      throw new Error(`Input time went backwards from ${this.#lastTime} to ${timeMilliseconds}`);
    }
    this.#lastTime = timeMilliseconds;
    const held = new Set(pressed);
    for (const [button, record] of this.#records) {
      if (record.pressedAt !== null && !held.has(button)) {
        record.holds.push(timeMilliseconds - record.pressedAt);
        record.pressedAt = null;
      }
    }
    for (const button of held) {
      const record = this.#records.get(button) ?? this.#create(button);
      if (record.pressedAt !== null) {
        continue;
      }
      record.pressedAt = timeMilliseconds;
      record.lastPressAt = timeMilliseconds;
      record.presses += 1;
      record.recentPresses = [...record.recentPresses.filter((time) => time >= timeMilliseconds - TAP_WINDOW_MILLISECONDS), timeMilliseconds];
      record.peakTapsPerSecond = Math.max(record.peakTapsPerSecond, record.recentPresses.length);
    }
  }

  #create(button: string): ButtonRecord {
    const record: ButtonRecord = { presses: 0, pressedAt: null, lastPressAt: 0, holds: [], recentPresses: [], peakTapsPerSecond: 0 };
    this.#records.set(button, record);
    return record;
  }

  stats(nowMilliseconds: number): ButtonStat[] {
    return [...this.#records]
      .sort(([, first], [, second]) => second.lastPressAt - first.lastPressAt)
      .map(([button, record]) => ({
        button,
        presses: record.presses,
        held: record.pressedAt !== null,
        currentHoldMilliseconds: record.pressedAt === null ? null : nowMilliseconds - record.pressedAt,
        lastHoldMilliseconds: record.holds.at(-1) ?? null,
        averageHoldMilliseconds: record.holds.length === 0 ? null : record.holds.reduce((sum, hold) => sum + hold, 0) / record.holds.length,
        longestHoldMilliseconds: record.holds.length === 0 ? null : Math.max(...record.holds),
        peakTapsPerSecond: record.peakTapsPerSecond,
      }));
  }

  reset(): void {
    this.#records = new Map();
    this.#lastTime = null;
  }
}
