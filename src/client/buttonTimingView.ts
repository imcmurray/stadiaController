// ⏱️ Per-button press counts, hold durations and tap rates.
import { ButtonTimingTracker, type ButtonStat } from '../shared/buttonTiming.ts';
import type { InputFrame } from '../shared/protocol.ts';
import { buttonLabel } from '../shared/stadiaLayout.ts';
import { create, element, formatMilliseconds } from './dom.ts';

const tracker = new ButtonTimingTracker();
const table = element<HTMLTableElement>('#timing-table');
const HEADINGS = ['Button', 'Presses', 'Holding / last hold', 'Average hold', 'Longest hold', 'Peak taps/s'];

export function updateButtonTiming(frame: InputFrame): void {
  tracker.update(frame.pressed, frame.timestampMicroseconds / 1000);
}

export function buttonStats(): ButtonStat[] {
  return tracker.stats(Date.now());
}

export function renderButtonTiming(): void {
  const stats = buttonStats();
  const header = create('tr');
  for (const heading of HEADINGS) {
    header.append(create('th', undefined, heading));
  }
  if (stats.length === 0) {
    const row = create('tr');
    const cell = create('td', 'muted', 'Press a button to start timing it.');
    cell.colSpan = HEADINGS.length;
    row.append(cell);
    table.replaceChildren(header, row);
    return;
  }
  table.replaceChildren(header, ...stats.map((stat) => {
    const row = create('tr');
    if (stat.held) row.className = 'held';
    for (const value of [
      buttonLabel(stat.button),
      String(stat.presses),
      stat.held ? `holding ${formatMilliseconds(stat.currentHoldMilliseconds)}` : formatMilliseconds(stat.lastHoldMilliseconds),
      formatMilliseconds(stat.averageHoldMilliseconds),
      formatMilliseconds(stat.longestHoldMilliseconds),
      String(stat.peakTapsPerSecond),
    ]) {
      row.append(create('td', undefined, value));
    }
    return row;
  }));
}

export function resetButtonTiming(): void {
  tracker.reset();
  renderButtonTiming();
}
