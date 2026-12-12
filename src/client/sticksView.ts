// 🎯 Stick accuracy: outer reach per direction, recent trail and resting offset for both sticks.
import type { AxisControl, AxisSnapshot, InputFrame } from '../shared/protocol.ts';
import { SECTOR_COUNT, StickAnalyzer } from '../shared/stickAnalysis.ts';
import { create, cssColor, element } from './dom.ts';

interface Stick {
  name: 'left' | 'right';
  xControl: AxisControl;
  yControl: AxisControl;
  analyzer: StickAnalyzer;
  canvas: HTMLCanvasElement;
  stats: HTMLDListElement;
  latest: { x: AxisSnapshot; y: AxisSnapshot } | null;
}

const CANVAS_CSS_SIZE = 220;
const PADDING = 14;

function makeStick(name: 'left' | 'right'): Stick {
  return {
    name,
    xControl: `${name}-x`,
    yControl: `${name}-y`,
    analyzer: new StickAnalyzer(),
    canvas: element<HTMLCanvasElement>(`#stick-canvas-${name}`),
    stats: element<HTMLDListElement>(`#stick-stats-${name}`),
    latest: null,
  };
}

const sticks = [makeStick('left'), makeStick('right')];

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function signed(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(3)}`;
}

function setStats(list: HTMLDListElement, entries: [string, string][]): void {
  list.replaceChildren(...entries.flatMap(([term, value]) => [create('dt', undefined, term), create('dd', undefined, value)]));
}

function draw(stick: Stick, now: number): void {
  const ratio = window.devicePixelRatio || 1;
  const size = CANVAS_CSS_SIZE * ratio;
  if (stick.canvas.width !== size) {
    stick.canvas.width = size;
    stick.canvas.height = size;
  }
  const context = stick.canvas.getContext('2d');
  if (context === null) {
    throw new Error('Canvas 2D context unavailable');
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, CANVAS_CSS_SIZE, CANVAS_CSS_SIZE);
  const center = CANVAS_CSS_SIZE / 2;
  const radius = center - PADDING;
  const toCanvas = (x: number, y: number): [number, number] => [center + x * radius, center + y * radius];
  const accent = cssColor('--accent');
  const muted = cssColor('--text-muted');
  const border = cssColor('--border');

  context.lineWidth = 1;
  context.strokeStyle = border;
  context.beginPath();
  context.arc(center, center, radius, 0, Math.PI * 2);
  context.moveTo(PADDING, center);
  context.lineTo(CANVAS_CSS_SIZE - PADDING, center);
  context.moveTo(center, PADDING);
  context.lineTo(center, CANVAS_CSS_SIZE - PADDING);
  context.stroke();

  const envelope = stick.analyzer.envelope;
  if (envelope.some((reach) => reach > 0)) {
    context.beginPath();
    envelope.forEach((reach, sector) => {
      const angle = ((sector + 0.5) / SECTOR_COUNT) * Math.PI * 2 - Math.PI;
      const [x, y] = toCanvas(Math.cos(angle) * reach, Math.sin(angle) * reach);
      if (sector === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.closePath();
    context.globalAlpha = 0.14;
    context.fillStyle = accent;
    context.fill();
    context.globalAlpha = 1;
    context.lineWidth = 2;
    context.strokeStyle = accent;
    context.stroke();
  }

  const trail = stick.analyzer.trail(now);
  context.lineWidth = 2;
  context.strokeStyle = muted;
  for (let index = 1; index < trail.length; index += 1) {
    const previous = trail[index - 1];
    const point = trail[index];
    if (previous === undefined || point === undefined) continue;
    context.globalAlpha = index / trail.length;
    context.beginPath();
    context.moveTo(...toCanvas(previous.x, previous.y));
    context.lineTo(...toCanvas(point.x, point.y));
    context.stroke();
  }
  context.globalAlpha = 1;

  const latest = trail.at(-1);
  if (latest !== undefined) {
    const [x, y] = toCanvas(latest.x, latest.y);
    context.beginPath();
    context.arc(x, y, 6, 0, Math.PI * 2);
    context.fillStyle = accent;
    context.fill();
    context.lineWidth = 2;
    context.strokeStyle = cssColor('--surface');
    context.stroke();
  }
}

function describe(stick: Stick, now: number): void {
  const coverage = stick.analyzer.coverage;
  const reach = stick.analyzer.averageReach;
  const rest = stick.analyzer.restingOffset(now);
  const latest = stick.latest;
  const range = latest?.x.minimum === null || latest === null ? null : `${latest.x.minimum}–${latest.x.maximum}`;
  const stepsPerSide = latest?.x.minimum === null || latest?.x.maximum === null || latest === null
    ? null
    : Math.floor(((latest.x.maximum as number) - (latest.x.minimum as number)) / 2);
  setStats(stick.stats, [
    ['Outer reach', reach === null ? `rotate fully to measure (${Math.round(coverage * 100)}% of directions seen)` : `${percent(reach)} average over ${Math.round(coverage * 100)}% of directions`],
    ['Resting offset', rest === null ? 'let go of the stick to measure' : `${percent(rest.distance)} (x ${signed(rest.x)}, y ${signed(rest.y)})`],
    ['Raw position', latest === null ? '—' : `x ${latest.x.raw}, y ${latest.y.raw}`],
    ['Range', range === null ? '—' : `${range} (${stepsPerSide} steps each side of centre)`],
  ]);
}

export function updateSticks(frame: InputFrame): void {
  const time = frame.timestampMicroseconds / 1000;
  for (const stick of sticks) {
    const x = frame.axes.find((axis) => axis.control === stick.xControl);
    const y = frame.axes.find((axis) => axis.control === stick.yControl);
    if (x === undefined || y === undefined || x.normalized === null || y.normalized === null) {
      continue;
    }
    const changed = stick.latest === null || stick.latest.x.raw !== x.raw || stick.latest.y.raw !== y.raw;
    stick.latest = { x, y };
    if (changed) {
      stick.analyzer.add(x.normalized, y.normalized, time);
    }
  }
}

export function renderSticks(): void {
  const now = Date.now();
  for (const stick of sticks) {
    draw(stick, now);
    describe(stick, now);
  }
}

export function resetSticks(): void {
  for (const stick of sticks) {
    stick.analyzer.reset();
    stick.latest = null;
  }
  renderSticks();
}
