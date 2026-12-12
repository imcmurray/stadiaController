// 💾 Collects a session's input frames and raw HID reports for export as JSON.
import type { ButtonStat } from './buttonTiming.ts';
import type { BatteryPoint, BluetoothStatus, ControllerInfo, HidReportView, InputFrame } from './protocol.ts';

export interface SessionLimits {
  frames: number;
  reports: number;
}

export interface SessionContext {
  controller: ControllerInfo | null;
  bluetooth: BluetoothStatus | null;
  batteryHistory: BatteryPoint[];
  buttonStats: ButtonStat[];
}

export interface SessionExport extends SessionContext {
  format: 'stadia-controller-session';
  version: 1;
  startedAtMilliseconds: number;
  exportedAtMilliseconds: number;
  frames: InputFrame[];
  hidReports: HidReportView[];
  droppedFrames: number;
  droppedReports: number;
}

export class SessionRecorder {
  readonly #limits: SessionLimits;
  #startedAt: number;
  #frames: InputFrame[] = [];
  #reports: HidReportView[] = [];
  #droppedFrames = 0;
  #droppedReports = 0;

  constructor(limits: SessionLimits, startedAtMilliseconds: number) {
    for (const [name, limit] of Object.entries(limits)) {
      if (!Number.isInteger(limit) || limit <= 0) {
        throw new Error(`Session ${name} limit must be a positive integer, received ${limit}`);
      }
    }
    this.#limits = limits;
    this.#startedAt = startedAtMilliseconds;
  }

  get counts(): { frames: number; reports: number } {
    return { frames: this.#frames.length, reports: this.#reports.length };
  }

  addFrame(frame: InputFrame): void {
    if (frame.events.length === 0) {
      return;
    }
    this.#frames.push(frame);
    if (this.#frames.length > this.#limits.frames) {
      this.#frames.shift();
      this.#droppedFrames += 1;
    }
  }

  addReport(report: HidReportView): void {
    this.#reports.push(report);
    if (this.#reports.length > this.#limits.reports) {
      this.#reports.shift();
      this.#droppedReports += 1;
    }
  }

  export(nowMilliseconds: number, context: SessionContext): SessionExport {
    return {
      format: 'stadia-controller-session',
      version: 1,
      startedAtMilliseconds: this.#startedAt,
      exportedAtMilliseconds: nowMilliseconds,
      ...context,
      frames: [...this.#frames],
      hidReports: [...this.#reports],
      droppedFrames: this.#droppedFrames,
      droppedReports: this.#droppedReports,
    };
  }

  reset(startedAtMilliseconds: number): void {
    this.#startedAt = startedAtMilliseconds;
    this.#frames = [];
    this.#reports = [];
    this.#droppedFrames = 0;
    this.#droppedReports = 0;
  }
}
