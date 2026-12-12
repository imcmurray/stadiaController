// 📳 Drives the controller's two rumble motors through its HID output report.
import type { ParsedDescriptor } from './hidDescriptor.ts';

// 🔩 Physical Input Device page (0x0F), usage 0x97 "DC Enable Actuators": two magnitudes, strong then weak.
const ACTUATOR_USAGE = 0x0f0097;

export interface RumbleLayout {
  reportId: number;
  magnitudeBits: number;
  maximum: number;
}

export interface RumbleMotors {
  strong: number;
  weak: number;
  active: boolean;
}

export function rumbleLayout(parsed: ParsedDescriptor): RumbleLayout | null {
  const field = parsed.outputFields.find((candidate) =>
    candidate.usages.includes(ACTUATOR_USAGE) && candidate.isVariable && candidate.reportCount === 2 && candidate.bitOffset === 0);
  if (field === undefined) {
    return null;
  }
  return { reportId: field.reportId, magnitudeBits: field.reportSize, maximum: field.logicalMaximum };
}

function assertMagnitude(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${name} rumble magnitude must be between 0 and 1, received ${value}`);
  }
}

export function encodeRumbleReport(layout: RumbleLayout, strong: number, weak: number): Uint8Array {
  assertMagnitude('Strong', strong);
  assertMagnitude('Weak', weak);
  if (layout.magnitudeBits % 8 !== 0) {
    throw new Error(`Rumble magnitudes must be whole bytes, descriptor says ${layout.magnitudeBits} bits`);
  }
  const magnitudeBytes = layout.magnitudeBits / 8;
  const report = new Uint8Array(1 + magnitudeBytes * 2);
  report[0] = layout.reportId;
  [strong, weak].forEach((magnitude, motor) => {
    let value = Math.round(magnitude * layout.maximum);
    for (let byte = 0; byte < magnitudeBytes; byte += 1) {
      report[1 + motor * magnitudeBytes + byte] = value & 0xff;
      value = Math.floor(value / 256);
    }
  });
  return report;
}

export class RumbleController {
  readonly #layout: RumbleLayout;
  readonly #write: (report: Uint8Array) => Promise<void>;
  readonly #onChange: (state: RumbleMotors) => void;
  #state: RumbleMotors = { strong: 0, weak: 0, active: false };
  #stopTimer: NodeJS.Timeout | null = null;
  #writes: Promise<void> = Promise.resolve();

  constructor(layout: RumbleLayout, write: (report: Uint8Array) => Promise<void>, onChange: (state: RumbleMotors) => void) {
    this.#layout = layout;
    this.#write = write;
    this.#onChange = onChange;
  }

  get state(): RumbleMotors {
    return { ...this.#state };
  }

  // 🧷 Writes are queued so a stop can never overtake the start it cancels.
  #send(strong: number, weak: number): Promise<void> {
    const report = encodeRumbleReport(this.#layout, strong, weak);
    this.#writes = this.#writes.then(() => this.#write(report));
    this.#state = { strong, weak, active: strong > 0 || weak > 0 };
    this.#onChange(this.state);
    return this.#writes;
  }

  #clearTimer(): void {
    if (this.#stopTimer !== null) {
      clearTimeout(this.#stopTimer);
      this.#stopTimer = null;
    }
  }

  async start(strong: number, weak: number, durationMilliseconds: number): Promise<void> {
    this.#clearTimer();
    await this.#send(strong, weak);
    this.#stopTimer = setTimeout(() => {
      this.#stopTimer = null;
      void this.#send(0, 0);
    }, durationMilliseconds);
  }

  async stop(): Promise<void> {
    this.#clearTimer();
    await this.#send(0, 0);
  }

  idle(): Promise<void> {
    return this.#writes;
  }
}
