// 🔋 Battery level over time as a step line, with disconnected stretches shaded and a hover readout.
import type { BatteryPoint } from '../shared/protocol.ts';
import { create, createSvg, element, formatClock } from './dom.ts';

const WIDTH = 600;
const HEIGHT = 170;
const MARGIN = { top: 12, right: 16, bottom: 26, left: 40 };
const PLOT_WIDTH = WIDTH - MARGIN.left - MARGIN.right;
const PLOT_HEIGHT = HEIGHT - MARGIN.top - MARGIN.bottom;

const svg = element<SVGSVGElement>('#battery-chart');
const tooltip = element<HTMLDivElement>('#battery-tooltip');
const table = element<HTMLTableElement>('#battery-table');
const summary = element<HTMLParagraphElement>('#battery-summary');
let history: BatteryPoint[] = [];

interface Segment {
  start: number;
  end: number;
  point: BatteryPoint;
}

function segments(now: number): Segment[] {
  return history.map((point, index) => ({ start: point.timeMilliseconds, end: history[index + 1]?.timeMilliseconds ?? now, point }));
}

export function setBatteryHistory(points: BatteryPoint[]): void {
  history = points;
  renderBattery();
}

export function batteryHistory(): BatteryPoint[] {
  return history;
}

function renderSummary(): void {
  const latest = history.at(-1);
  const levels = history.map((point) => point.percentage).filter((value) => value !== null);
  const disconnects = history.filter((point, index) => index > 0 && !point.connected && history[index - 1]?.connected === true).length;
  summary.textContent = latest === undefined
    ? 'No battery reading yet. The level appears once the controller connects.'
    : `${latest.percentage === null ? '—' : `${latest.percentage}%`} now · ${levels.length === 0 ? '' : `range ${Math.min(...levels)}–${Math.max(...levels)}%`} · ${disconnects} disconnect${disconnects === 1 ? '' : 's'} since ${formatClock(history[0]?.timeMilliseconds ?? Date.now(), false)}`;
}

function renderTable(): void {
  const header = create('tr');
  for (const heading of ['Time', 'Level', 'Connection']) {
    header.append(create('th', undefined, heading));
  }
  table.replaceChildren(header, ...history.map((point) => {
    const row = create('tr');
    row.append(
      create('td', undefined, formatClock(point.timeMilliseconds, false)),
      create('td', undefined, point.percentage === null ? '—' : `${point.percentage}%`),
      create('td', undefined, point.connected ? 'connected' : 'disconnected'),
    );
    return row;
  }));
}

export function renderBattery(): void {
  renderSummary();
  renderTable();
  svg.replaceChildren();
  const now = Date.now();
  const first = history[0];
  svg.toggleAttribute('hidden', first === undefined);
  if (first === undefined) {
    return;
  }
  const span = Math.max(now - first.timeMilliseconds, 60_000);
  const xFor = (time: number) => MARGIN.left + ((time - first.timeMilliseconds) / span) * PLOT_WIDTH;
  const yFor = (percentage: number) => MARGIN.top + (1 - percentage / 100) * PLOT_HEIGHT;

  for (const level of [0, 50, 100]) {
    svg.append(
      createSvg('line', { class: 'chart-grid', x1: MARGIN.left, x2: WIDTH - MARGIN.right, y1: yFor(level), y2: yFor(level) }),
      createSvg('text', { class: 'chart-axis', x: MARGIN.left - 6, y: yFor(level) + 4, 'text-anchor': 'end' }),
    );
    (svg.lastChild as SVGTextElement).textContent = `${level}%`;
  }
  for (const [time, anchor] of [[first.timeMilliseconds, 'start'], [now, 'end']] as const) {
    const label = createSvg('text', { class: 'chart-axis', x: xFor(time), y: HEIGHT - 6, 'text-anchor': anchor });
    label.textContent = formatClock(time, false);
    svg.append(label);
  }

  // 📈 Consecutive readings join into one step line; a stretch with no reading starts a new run.
  const runs: string[] = [];
  let run = '';
  for (const segment of segments(now)) {
    if (!segment.point.connected) {
      svg.append(createSvg('rect', {
        class: 'chart-disconnected', x: xFor(segment.start), y: MARGIN.top,
        width: Math.max(1, xFor(segment.end) - xFor(segment.start)), height: PLOT_HEIGHT,
      }));
    }
    if (segment.point.percentage === null) {
      if (run !== '') runs.push(run);
      run = '';
      continue;
    }
    const y = yFor(segment.point.percentage);
    run += `${run === '' ? 'M' : 'L'}${xFor(segment.start)} ${y} L${xFor(segment.end)} ${y} `;
  }
  if (run !== '') runs.push(run);
  svg.append(createSvg('path', { class: 'chart-line', d: runs.join(' ') }));

  const crosshair = createSvg('line', { class: 'chart-crosshair', y1: MARGIN.top, y2: MARGIN.top + PLOT_HEIGHT, x1: 0, x2: 0, visibility: 'hidden' });
  const marker = createSvg('circle', { class: 'chart-marker', r: 5, cx: 0, cy: 0, visibility: 'hidden' });
  const hitArea = createSvg('rect', { class: 'chart-hit', x: MARGIN.left, y: 0, width: PLOT_WIDTH, height: HEIGHT });
  svg.append(crosshair, marker, hitArea);

  hitArea.addEventListener('pointermove', (event) => {
    const bounds = svg.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width) * WIDTH;
    const time = first.timeMilliseconds + ((x - MARGIN.left) / PLOT_WIDTH) * span;
    const segment = segments(now).find((candidate) => time >= candidate.start && time <= candidate.end) ?? segments(now).at(-1);
    if (segment === undefined) return;
    crosshair.setAttribute('x1', String(x));
    crosshair.setAttribute('x2', String(x));
    crosshair.setAttribute('visibility', 'visible');
    if (segment.point.percentage === null) {
      marker.setAttribute('visibility', 'hidden');
    } else {
      marker.setAttribute('cx', String(x));
      marker.setAttribute('cy', String(yFor(segment.point.percentage)));
      marker.setAttribute('visibility', 'visible');
    }
    tooltip.hidden = false;
    tooltip.textContent = `${formatClock(time, false)} · ${segment.point.percentage === null ? 'no reading' : `${segment.point.percentage}%`} · ${segment.point.connected ? 'connected' : 'disconnected'}`;
    tooltip.style.left = `${Math.min(Math.max(((x / WIDTH) * 100), 15), 85)}%`;
  });
  hitArea.addEventListener('pointerleave', () => {
    crosshair.setAttribute('visibility', 'hidden');
    marker.setAttribute('visibility', 'hidden');
    tooltip.hidden = true;
  });
}
