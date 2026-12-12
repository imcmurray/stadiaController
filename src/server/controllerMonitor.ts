// 👀 Watches for a Stadia controller's input devices, streams evdev events and raw HID reports.
import { constants } from 'node:fs';
import { open, readFile, type FileHandle } from 'node:fs/promises';
import type { ControllerInfo, HidReportView, InputDeviceInfo, InputFrame, Notice, RumbleState } from '../shared/protocol.ts';
import { ControllerState } from './controllerState.ts';
import { absoluteAxisName, eventTypeName, keyName, miscellaneousName } from './evdevCodes.ts';
import { DeviceReader } from './deviceReader.ts';
import { RumbleController, rumbleLayout, type RumbleLayout } from './rumble.ts';
import { decodeInputReport, parseReportDescriptor, usageName, type ParsedDescriptor } from './hidDescriptor.ts';
import { INPUT_EVENT_BYTE_LENGTH, InputEventDecoder } from './inputEvent.ts';
import { decodeCapabilityBitmap, eventNodeNames, parseProcInputDevices, type ProcInputDevice } from './procInputDevices.ts';
import { absoluteAxisRangesFromDescriptor, DEFAULT_STADIA_AXIS_RANGES, isStadiaInputDevice, type AxisRange } from './stadiaMapping.ts';
import { EMPTY_VIRTUAL_INPUT, virtualInputEvents, type VirtualInputState } from './virtualInput.ts';
import { busName, findHidrawForHidDirectory, hidDeviceDirectoryForInput } from './sysfs.ts';

export const UDEV_FIX_COMMAND =
  'sudo install -m 644 udev/70-stadia-controller.rules /etc/udev/rules.d/ && sudo udevadm control --reload && sudo udevadm trigger --subsystem-match=hidraw';

// ⏱️ Kernel queues events between polls, so nothing is lost; this only bounds the added latency.
const POLL_MILLISECONDS = 4;
const HID_REPORT_MAXIMUM_BYTES = 4096;

export interface ControllerMonitorListener {
  controller(info: ControllerInfo | null): void;
  frame(frame: InputFrame): void;
  hidReport(report: HidReportView): void;
  notice(notice: Notice): void;
  rumble(state: RumbleState): void;
}

interface OpenController {
  key: string;
  info: ControllerInfo;
  readers: DeviceReader[];
  rumble: RumbleController | null;
  rumbleWriter: FileHandle | null;
}

const NO_CONTROLLER_RUMBLE: RumbleState = { available: false, reason: 'No controller connected', strong: 0, weak: 0, active: false };

function hexadecimal(value: number, width: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(width, '0')}`;
}

function bytesToHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex').replace(/(..)(?!$)/g, '$1 ').toUpperCase();
}

function errorCode(error: unknown): string | null {
  return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function describeInputDevice(device: ProcInputDevice, eventNode: string): InputDeviceInfo {
  const codes = (bitmap: string) => decodeCapabilityBitmap(device.bitmaps[bitmap] ?? '0');
  return {
    eventNode: `/dev/input/${eventNode}`,
    name: device.name,
    phys: device.phys,
    uniq: device.uniq,
    sysfs: device.sysfs,
    handlers: device.handlers,
    version: hexadecimal(device.version, 4),
    supportedEventTypes: codes('EV').map(eventTypeName),
    keys: codes('KEY').map(keyName),
    absoluteAxes: codes('ABS').map(absoluteAxisName),
    miscellaneous: codes('MSC').map(miscellaneousName),
    error: null,
  };
}

function groupByHidDevice(devices: ProcInputDevice[]): Map<string, ProcInputDevice[]> {
  const groups = new Map<string, ProcInputDevice[]>();
  for (const device of devices) {
    const hidDirectory = hidDeviceDirectoryForInput(device.sysfs);
    groups.set(hidDirectory, [...(groups.get(hidDirectory) ?? []), device]);
  }
  return groups;
}

export class ControllerMonitor {
  readonly #listener: ControllerMonitorListener;
  #current: OpenController | null = null;
  #timer: NodeJS.Timeout | null = null;
  #scanning = false;
  #lastScanError: string | null = null;
  #rumbleState: RumbleState = NO_CONTROLLER_RUMBLE;
  #axisRanges: ReadonlyMap<number, AxisRange> = DEFAULT_STADIA_AXIS_RANGES;
  #state = new ControllerState(DEFAULT_STADIA_AXIS_RANGES);
  #virtual: VirtualInputState = EMPTY_VIRTUAL_INPUT;

  constructor(listener: ControllerMonitorListener) {
    this.#listener = listener;
  }

  get controller(): ControllerInfo | null {
    return this.#current?.info ?? null;
  }

  #emit(frame: InputFrame | null): void {
    if (frame !== null) {
      this.#listener.frame(frame);
    }
  }

  // 🖱️ On-screen input runs through the same ControllerState as the real controller.
  applyVirtual(next: VirtualInputState): void {
    const events = virtualInputEvents(this.#virtual, next, this.#axisRanges, Date.now() * 1000);
    this.#virtual = next;
    for (const event of events) {
      this.#emit(this.#state.apply(event, true));
    }
  }

  // 🔁 A new controller (or none) means new axis ranges; on-screen buttons still held carry over.
  #replaceState(ranges: ReadonlyMap<number, AxisRange>): void {
    this.#axisRanges = ranges;
    this.#state = new ControllerState(ranges);
    for (const event of virtualInputEvents(EMPTY_VIRTUAL_INPUT, this.#virtual, ranges, Date.now() * 1000)) {
      this.#emit(this.#state.apply(event, true));
    }
  }

  get rumbleState(): RumbleState {
    return this.#rumbleState;
  }

  #setRumbleState(state: RumbleState): void {
    this.#rumbleState = state;
    this.#listener.rumble(state);
  }

  #requireRumble(): RumbleController {
    const rumble = this.#current?.rumble ?? null;
    if (rumble === null) {
      throw new Error(`Rumble unavailable: ${this.#rumbleState.reason ?? 'no controller'}`);
    }
    return rumble;
  }

  async rumble(strong: number, weak: number, durationMilliseconds: number): Promise<void> {
    await this.#requireRumble().start(strong, weak, durationMilliseconds);
  }

  async stopRumble(): Promise<void> {
    const rumble = this.#current?.rumble ?? null;
    if (rumble !== null) {
      await rumble.stop();
    }
  }

  start(intervalMilliseconds: number): void {
    void this.#scanSafely();
    this.#timer = setInterval(() => void this.#scanSafely(), intervalMilliseconds);
  }

  async stop(): Promise<void> {
    if (this.#timer !== null) {
      clearInterval(this.#timer);
    }
    await this.#close();
  }

  // 🚧 Service boundary: a failed scan (e.g. a device vanishing mid-read) is reported and retried next tick.
  async #scanSafely(): Promise<void> {
    if (this.#scanning) {
      return;
    }
    this.#scanning = true;
    try {
      await this.#scan();
      this.#lastScanError = null;
    } catch (error) {
      const message = `Controller scan failed: ${errorMessage(error)}`;
      if (message !== this.#lastScanError) {
        this.#lastScanError = message;
        this.#listener.notice({ level: 'error', message });
      }
    } finally {
      this.#scanning = false;
    }
  }

  async #scan(): Promise<void> {
    const devices = parseProcInputDevices(await readFile('/proc/bus/input/devices', 'utf8'))
      .filter(isStadiaInputDevice);
    const groups = [...groupByHidDevice(devices)].sort(([first], [second]) => first.localeCompare(second));
    const chosen = groups[0];
    const key = chosen === undefined
      ? null
      : `${chosen[0]}|${chosen[1].flatMap((device) => eventNodeNames(device.handlers)).join(',')}`;
    if (key === (this.#current?.key ?? null)) {
      return;
    }
    await this.#close();
    if (chosen === undefined || key === null) {
      this.#listener.controller(null);
      this.#replaceState(DEFAULT_STADIA_AXIS_RANGES);
      this.#setRumbleState(NO_CONTROLLER_RUMBLE);
      this.#listener.notice({ level: 'info', message: 'Stadia controller disconnected' });
      return;
    }
    if (groups.length > 1) {
      this.#listener.notice({ level: 'warning', message: `${groups.length} Stadia controllers found; showing the first one` });
    }
    await this.#open(key, chosen[0], chosen[1]);
  }

  async #open(key: string, hidDirectory: string, devices: ProcInputDevice[]): Promise<void> {
    const primary = devices[0];
    if (primary === undefined) {
      throw new Error(`No input devices for ${hidDirectory}`);
    }
    const hidraw = await findHidrawForHidDirectory(hidDirectory);
    const parsed = hidraw === null ? null : parseReportDescriptor(hidraw.descriptor);
    const info: ControllerInfo = {
      hidDevicePath: `/sys${hidDirectory}`,
      name: primary.name,
      bus: `${busName(primary.bus)} (${hexadecimal(primary.bus, 2)})`,
      vendorId: hexadecimal(primary.vendor, 4),
      productId: hexadecimal(primary.product, 4),
      version: hexadecimal(primary.version, 4),
      uniq: primary.uniq,
      phys: primary.phys,
      inputDevices: devices.flatMap((device) => eventNodeNames(device.handlers).map((node) => describeInputDevice(device, node))),
      hidraw: {
        node: hidraw === null ? null : `/dev/${hidraw.node}`,
        access: hidraw === null ? 'not-found' : 'ok',
        error: null,
        driver: hidraw?.uevent['DRIVER'] ?? null,
        descriptorHex: hidraw === null ? '' : bytesToHex(hidraw.descriptor),
        descriptorItems: (parsed?.items ?? []).map((item) => ({
          offset: item.offset,
          bytesHex: bytesToHex(Uint8Array.from(item.bytes)),
          depth: item.depth,
          description: item.description,
        })),
        inputFields: (parsed?.inputFields ?? []).map((field) => ({
          reportId: field.reportId,
          bitOffset: field.bitOffset,
          reportSize: field.reportSize,
          reportCount: field.reportCount,
          logicalMinimum: field.logicalMinimum,
          logicalMaximum: field.logicalMaximum,
          usages: field.usages.map(usageName),
          flags: field.flags,
        })),
        rumbleReportId: null,
      },
    };
    const current: OpenController = { key, info, readers: [], rumble: null, rumbleWriter: null };
    this.#current = current;

    this.#replaceState(parsed === null ? DEFAULT_STADIA_AXIS_RANGES : absoluteAxisRangesFromDescriptor(parsed));
    for (const inputDevice of info.inputDevices) {
      await this.#openEventNode(current, inputDevice);
    }
    if (hidraw !== null && parsed !== null) {
      await this.#openHidraw(current, parsed);
      const layout = rumbleLayout(parsed);
      info.hidraw.rumbleReportId = layout?.reportId ?? null;
      await this.#openRumble(current, layout);
    } else {
      this.#setRumbleState({ ...NO_CONTROLLER_RUMBLE, reason: 'No hidraw node for this controller' });
    }
    this.#listener.controller(info);
    this.#listener.notice({ level: 'info', message: `Connected to ${info.name} over ${info.bus}` });
  }

  #reportEnd(current: OpenController, path: string, error: Error | null): void {
    if (this.#current === current && error !== null && errorCode(error) !== 'ENODEV') {
      this.#listener.notice({ level: 'error', message: `${path}: ${errorMessage(error)}` });
    }
  }

  async #openEventNode(current: OpenController, inputDevice: InputDeviceInfo): Promise<void> {
    const decoder = new InputEventDecoder();
    try {
      current.readers.push(await DeviceReader.open(inputDevice.eventNode, {
        chunkBytes: INPUT_EVENT_BYTE_LENGTH * 64,
        pollMilliseconds: POLL_MILLISECONDS,
        onData: (chunk) => {
          for (const event of decoder.push(chunk)) {
            this.#emit(this.#state.apply(event));
          }
        },
        onEnd: (error) => this.#reportEnd(current, inputDevice.eventNode, error),
      }));
    } catch (error) {
      inputDevice.error = errorMessage(error);
      this.#listener.notice({ level: 'error', message: `Cannot read ${inputDevice.eventNode}: ${inputDevice.error}` });
    }
  }

  #describeReport(parsed: ParsedDescriptor, bytes: Uint8Array): HidReportView {
    const base = { receivedAtMilliseconds: Date.now(), bytesHex: bytesToHex(bytes) };
    try {
      const decoded = decodeInputReport(parsed, bytes);
      return { ...base, reportId: decoded.reportId, values: decoded.values, decodeError: null };
    } catch (error) {
      return { ...base, reportId: parsed.usesReportIds ? (bytes[0] ?? 0) : 0, values: null, decodeError: errorMessage(error) };
    }
  }

  async #openHidraw(current: OpenController, parsed: ParsedDescriptor): Promise<void> {
    const hidrawInfo = current.info.hidraw;
    const node = hidrawInfo.node as string;
    try {
      current.readers.push(await DeviceReader.open(node, {
        chunkBytes: HID_REPORT_MAXIMUM_BYTES,
        pollMilliseconds: POLL_MILLISECONDS,
        onData: (chunk) => this.#listener.hidReport(this.#describeReport(parsed, new Uint8Array(chunk))),
        onEnd: (error) => this.#reportEnd(current, node, error),
      }));
    } catch (error) {
      hidrawInfo.access = errorCode(error) === 'EACCES' ? 'permission-denied' : 'error';
      hidrawInfo.error = errorMessage(error);
      this.#listener.notice({
        level: 'warning',
        message: hidrawInfo.access === 'permission-denied'
          ? `No permission to read raw HID reports from ${node}. Install the udev rule: ${UDEV_FIX_COMMAND}`
          : `Cannot read ${node}: ${hidrawInfo.error}`,
      });
    }
  }

  async #openRumble(current: OpenController, layout: RumbleLayout | null): Promise<void> {
    const node = current.info.hidraw.node as string;
    if (layout === null) {
      this.#setRumbleState({ ...NO_CONTROLLER_RUMBLE, reason: 'The report descriptor has no rumble output report' });
      return;
    }
    try {
      current.rumbleWriter = await open(node, constants.O_WRONLY | constants.O_NONBLOCK);
    } catch (error) {
      const reason = errorCode(error) === 'EACCES'
        ? `No write permission for ${node}; install the udev rule`
        : `Cannot open ${node} for writing: ${errorMessage(error)}`;
      this.#setRumbleState({ ...NO_CONTROLLER_RUMBLE, reason });
      return;
    }
    const writer = current.rumbleWriter;
    current.rumble = new RumbleController(layout, async (report) => {
      await writer.write(report);
    }, (motors) => {
      if (this.#current === current) {
        this.#setRumbleState({ available: true, reason: null, ...motors });
      }
    });
    this.#setRumbleState({ available: true, reason: null, strong: 0, weak: 0, active: false });
  }

  // 🚧 Closing after the controller vanished: the final "motors off" write is expected to fail with ENODEV.
  async #close(): Promise<void> {
    const current = this.#current;
    this.#current = null;
    if (current === null) {
      return;
    }
    if (current.rumble !== null && current.rumble.state.active) {
      await current.rumble.stop().catch((error: unknown) => {
        if (errorCode(error) !== 'ENODEV') {
          this.#listener.notice({ level: 'warning', message: `Could not stop rumble: ${errorMessage(error)}` });
        }
      });
    }
    await Promise.all(current.readers.map((reader) => reader.stop()));
    await current.rumbleWriter?.close();
  }
}
