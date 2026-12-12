// 🧬 HID report descriptor parser and input report decoder (HID 1.11, section 6.2.2).

export interface DescriptorItem {
  offset: number;
  bytes: number[];
  depth: number;
  description: string;
}

export interface ReportField {
  reportId: number;
  usages: number[];
  logicalMinimum: number;
  logicalMaximum: number;
  reportSize: number;
  reportCount: number;
  bitOffset: number;
  isConstant: boolean;
  isVariable: boolean;
  isRelative: boolean;
  flags: string[];
}

export interface ParsedDescriptor {
  items: DescriptorItem[];
  inputFields: ReportField[];
  outputFields: ReportField[];
  usesReportIds: boolean;
}

export interface DecodedReport {
  reportId: number;
  values: { usage: string; value: number }[];
}

const USAGE_PAGE_NAMES = new Map<number, string>([
  [0x01, 'Generic Desktop'], [0x02, 'Simulation Controls'], [0x05, 'Game Controls'], [0x06, 'Generic Device Controls'],
  [0x07, 'Keyboard/Keypad'], [0x08, 'LED'], [0x09, 'Button'], [0x0a, 'Ordinal'], [0x0c, 'Consumer'],
  [0x0f, 'Physical Input Device'],
]);

const USAGE_NAMES = new Map<number, string>([
  [0x10001, 'Pointer'], [0x10002, 'Mouse'], [0x10004, 'Joystick'], [0x10005, 'Game Pad'], [0x10006, 'Keyboard'],
  [0x10007, 'Keypad'], [0x10008, 'Multi-axis Controller'], [0x10030, 'X'], [0x10031, 'Y'], [0x10032, 'Z'],
  [0x10033, 'Rx'], [0x10034, 'Ry'], [0x10035, 'Rz'], [0x10036, 'Slider'], [0x10037, 'Dial'], [0x10038, 'Wheel'],
  [0x10039, 'Hat Switch'], [0x1003d, 'Start'], [0x1003e, 'Select'], [0x10085, 'System Main Menu'],
  [0x10090, 'D-pad Up'], [0x10091, 'D-pad Down'], [0x10092, 'D-pad Right'], [0x10093, 'D-pad Left'],
  [0x200ba, 'Rudder'], [0x200bb, 'Throttle'], [0x200c4, 'Accelerator'], [0x200c5, 'Brake'],
  [0xc0001, 'Consumer Control'], [0xc0040, 'Menu'], [0xc00b0, 'Play'], [0xc00cd, 'Play/Pause'], [0xc00e2, 'Mute'],
  [0xc00e9, 'Volume Increment'], [0xc00ea, 'Volume Decrement'], [0xc0221, 'AC Search'], [0xc0223, 'AC Home'],
  [0xc0224, 'AC Back'], [0xc0225, 'AC Forward'],
]);

const COLLECTION_TYPES = ['Physical', 'Application', 'Logical', 'Report', 'Named Array', 'Usage Switch', 'Usage Modifier'];

function hexadecimal(value: number, width: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(width, '0')}`;
}

export function usagePageName(page: number): string {
  if (page >= 0xff00) {
    return `Vendor Defined ${hexadecimal(page, 4)}`;
  }
  return USAGE_PAGE_NAMES.get(page) ?? `Page ${hexadecimal(page, 4)}`;
}

export function usageName(usage: number): string {
  const page = Math.floor(usage / 0x10000);
  const id = usage % 0x10000;
  if (page === 0x09) {
    return id === 0 ? 'No Button' : `Button ${id}`;
  }
  if (page === 0x0a) {
    return `Instance ${id}`;
  }
  return USAGE_NAMES.get(usage) ?? `Page ${hexadecimal(page, 4)} Usage ${hexadecimal(id, 2)}`;
}

function mainItemFlags(data: number, kind: 'Input' | 'Output' | 'Feature'): string[] {
  const flags = [
    data & 0x01 ? 'Const' : 'Data',
    data & 0x02 ? 'Var' : 'Array',
    data & 0x04 ? 'Rel' : 'Abs',
  ];
  if (data & 0x08) flags.push('Wrap');
  if (data & 0x10) flags.push('Non Linear');
  if (data & 0x20) flags.push('No Preferred');
  if (data & 0x40) flags.push('Null State');
  if (data & 0x80 && kind !== 'Input') flags.push('Volatile');
  if (data & 0x100) flags.push('Buffered Bytes');
  return flags;
}

interface GlobalState {
  usagePage: number;
  logicalMinimum: number;
  logicalMaximumUnsigned: number;
  logicalMaximumSigned: number;
  reportSize: number;
  reportId: number;
  reportCount: number;
}

interface LocalState {
  usages: number[];
  usageMinimum: number | null;
  usageMaximum: number | null;
}

function emptyLocalState(): LocalState {
  return { usages: [], usageMinimum: null, usageMaximum: null };
}

function readUnsigned(bytes: Uint8Array, start: number, length: number): number {
  let value = 0;
  for (let index = length - 1; index >= 0; index -= 1) {
    value = value * 256 + (bytes[start + index] ?? 0);
  }
  return value;
}

function toSigned(value: number, bitLength: number): number {
  const limit = 2 ** (bitLength - 1);
  return value >= limit ? value - 2 ** bitLength : value;
}

function fullUsage(data: number, size: number, usagePage: number): number {
  return size === 4 ? data : usagePage * 0x10000 + data;
}

function resolvedLogicalMaximum(global: GlobalState): number {
  return global.logicalMinimum < 0 ? global.logicalMaximumSigned : global.logicalMaximumUnsigned;
}

function resolveUsages(local: LocalState): number[] {
  if (local.usageMinimum === null || local.usageMaximum === null) {
    return local.usages;
  }
  const range: number[] = [];
  for (let usage = local.usageMinimum; usage <= local.usageMaximum; usage += 1) {
    range.push(usage);
  }
  return [...local.usages, ...range];
}

export function parseReportDescriptor(descriptor: Uint8Array): ParsedDescriptor {
  const items: DescriptorItem[] = [];
  const inputFields: ReportField[] = [];
  const outputFields: ReportField[] = [];
  const globalStack: GlobalState[] = [];
  const bitOffsets = new Map<string, number>();
  let global: GlobalState = {
    usagePage: 0, logicalMinimum: 0, logicalMaximumUnsigned: 0, logicalMaximumSigned: 0,
    reportSize: 0, reportId: 0, reportCount: 0,
  };
  let local = emptyLocalState();
  let usesReportIds = false;
  let depth = 0;
  let offset = 0;

  while (offset < descriptor.length) {
    const prefix = descriptor[offset] as number;
    if (prefix === 0xfe) {
      const dataLength = descriptor[offset + 1];
      if (dataLength === undefined || offset + 3 + dataLength > descriptor.length) {
        throw new Error(`Report descriptor long item is truncated at byte ${offset}`);
      }
      const itemLength = 3 + dataLength;
      items.push({ offset, bytes: [...descriptor.subarray(offset, offset + itemLength)], depth, description: 'Long Item' });
      offset += itemLength;
      continue;
    }

    const sizeCode = prefix & 0x03;
    const size = sizeCode === 3 ? 4 : sizeCode;
    const itemType = (prefix >> 2) & 0x03;
    const tag = prefix >> 4;
    if (offset + 1 + size > descriptor.length) {
      throw new Error(`Report descriptor item is truncated at byte ${offset}`);
    }
    const data = readUnsigned(descriptor, offset + 1, size);
    const signedData = size === 0 ? 0 : toSigned(data, size * 8);
    const bytes = [...descriptor.subarray(offset, offset + 1 + size)];
    let itemDepth = depth;
    let description: string;

    if (itemType === 0) {
      if (tag === 0x8 || tag === 0x9 || tag === 0xb) {
        const kind = tag === 0x8 ? 'Input' : tag === 0x9 ? 'Output' : 'Feature';
        const flags = mainItemFlags(data, kind);
        description = `${kind} (${flags.join(',')})`;
        const offsetKey = `${kind}:${global.reportId}`;
        const bitOffset = bitOffsets.get(offsetKey) ?? 0;
        if (kind !== 'Feature') {
          (kind === 'Input' ? inputFields : outputFields).push({
            reportId: global.reportId,
            usages: (data & 0x01) ? [] : resolveUsages(local),
            logicalMinimum: global.logicalMinimum,
            logicalMaximum: resolvedLogicalMaximum(global),
            reportSize: global.reportSize,
            reportCount: global.reportCount,
            bitOffset,
            isConstant: (data & 0x01) !== 0,
            isVariable: (data & 0x02) !== 0,
            isRelative: (data & 0x04) !== 0,
            flags,
          });
        }
        bitOffsets.set(offsetKey, bitOffset + global.reportSize * global.reportCount);
      } else if (tag === 0xa) {
        description = `Collection (${COLLECTION_TYPES[data] ?? (data >= 0x80 ? 'Vendor Defined' : hexadecimal(data, 2))})`;
        depth += 1;
      } else if (tag === 0xc) {
        depth -= 1;
        itemDepth = depth;
        description = 'End Collection';
      } else {
        description = `Reserved Main Item ${hexadecimal(tag, 1)}`;
      }
      local = emptyLocalState();
    } else if (itemType === 1) {
      switch (tag) {
        case 0x0:
          global.usagePage = data;
          description = `Usage Page (${usagePageName(data)})`;
          break;
        case 0x1:
          global.logicalMinimum = signedData;
          description = `Logical Minimum (${signedData})`;
          break;
        case 0x2:
          global.logicalMaximumUnsigned = data;
          global.logicalMaximumSigned = signedData;
          description = `Logical Maximum (${resolvedLogicalMaximum(global)})`;
          break;
        case 0x3:
          description = `Physical Minimum (${signedData})`;
          break;
        case 0x4:
          description = `Physical Maximum (${signedData})`;
          break;
        case 0x5:
          description = `Unit Exponent (${signedData})`;
          break;
        case 0x6:
          description = `Unit (${hexadecimal(data, 2)})`;
          break;
        case 0x7:
          global.reportSize = data;
          description = `Report Size (${data})`;
          break;
        case 0x8:
          global.reportId = data;
          usesReportIds = true;
          description = `Report ID (${data})`;
          break;
        case 0x9:
          global.reportCount = data;
          description = `Report Count (${data})`;
          break;
        case 0xa:
          globalStack.push({ ...global });
          description = 'Push';
          break;
        case 0xb: {
          const restored = globalStack.pop();
          if (restored === undefined) {
            throw new Error(`Report descriptor Pop without Push at byte ${offset}`);
          }
          global = restored;
          description = 'Pop';
          break;
        }
        default:
          description = `Reserved Global Item ${hexadecimal(tag, 1)}`;
      }
    } else if (itemType === 2) {
      switch (tag) {
        case 0x0: {
          const usage = fullUsage(data, size, global.usagePage);
          local.usages.push(usage);
          description = `Usage (${usageName(usage)})`;
          break;
        }
        case 0x1: {
          local.usageMinimum = fullUsage(data, size, global.usagePage);
          description = `Usage Minimum (${usageName(local.usageMinimum)})`;
          break;
        }
        case 0x2: {
          local.usageMaximum = fullUsage(data, size, global.usagePage);
          description = `Usage Maximum (${usageName(local.usageMaximum)})`;
          break;
        }
        case 0x3:
          description = `Designator Index (${data})`;
          break;
        case 0x7:
          description = `String Index (${data})`;
          break;
        case 0xa:
          description = `Delimiter (${data})`;
          break;
        default:
          description = `Local Item ${hexadecimal(tag, 1)} (${data})`;
      }
    } else {
      description = `Reserved Item ${hexadecimal(prefix, 2)}`;
    }

    items.push({ offset, bytes, depth: itemDepth, description });
    offset += 1 + size;
  }

  return { items, inputFields, outputFields, usesReportIds };
}

function readBits(data: Uint8Array, bitOffset: number, bitLength: number): number {
  if (bitOffset + bitLength > data.length * 8) {
    throw new Error(`Report has ${data.length} data bytes but the descriptor needs bit ${bitOffset + bitLength}`);
  }
  let value = 0;
  for (let bit = bitLength - 1; bit >= 0; bit -= 1) {
    const position = bitOffset + bit;
    value = value * 2 + (((data[position >> 3] as number) >> (position & 7)) & 1);
  }
  return value;
}

export function decodeInputReport(parsed: ParsedDescriptor, report: Uint8Array): DecodedReport {
  const reportId = parsed.usesReportIds ? (report[0] ?? 0) : 0;
  const data = parsed.usesReportIds ? report.subarray(1) : report;
  const fields = parsed.inputFields.filter((field) => field.reportId === reportId);
  if (fields.length === 0) {
    throw new Error(`Report ID ${reportId} is not described by the report descriptor`);
  }
  const values: DecodedReport['values'] = [];
  for (const field of fields) {
    if (field.isConstant) {
      continue;
    }
    for (let index = 0; index < field.reportCount; index += 1) {
      const raw = readBits(data, field.bitOffset + index * field.reportSize, field.reportSize);
      const value = field.logicalMinimum < 0 ? toSigned(raw, field.reportSize) : raw;
      if (field.isVariable) {
        const usage = field.usages[index] ?? field.usages.at(-1);
        values.push({ usage: usage === undefined ? 'Unnamed' : usageName(usage), value });
      } else {
        const usage = value >= field.logicalMinimum && value <= field.logicalMaximum
          ? field.usages[value - field.logicalMinimum]
          : undefined;
        if (usage !== undefined) {
          values.push({ usage: usageName(usage), value: 1 });
        }
      }
    }
  }
  return { reportId, values };
}
