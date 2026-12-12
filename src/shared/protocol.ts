// 📡 Messages the server pushes to the browser over the /ws WebSocket.
import type { ActionConfig } from './actionConfig.ts';

export interface BluetoothService {
  uuid: string;
  name: string | null;
}

export interface BluetoothDevice {
  objectPath: string;
  address: string;
  addressType: string | null;
  name: string | null;
  alias: string | null;
  paired: boolean;
  bonded: boolean | null;
  trusted: boolean;
  connected: boolean;
  servicesResolved: boolean | null;
  rssi: number | null;
  txPower: number | null;
  icon: string | null;
  deviceClass: number | null;
  appearance: number | null;
  modalias: string | null;
  batteryPercentage: number | null;
  services: BluetoothService[];
  gatt: GattServiceView[] | null;
}

export interface GattCharacteristicView {
  uuid: string;
  shortUuid: string;
  name: string | null;
  flags: string[];
  valueHex: string | null;
  decoded: string | null;
  error: string | null;
}

export interface GattServiceView {
  uuid: string;
  name: string | null;
  characteristics: GattCharacteristicView[];
}

export interface BluetoothAdapter {
  objectPath: string;
  address: string;
  name: string | null;
  powered: boolean;
  discovering: boolean;
}

export type BluetoothStatus =
  | { available: true; adapters: BluetoothAdapter[]; devices: BluetoothDevice[] }
  | { available: false; error: string };

export interface InputDeviceInfo {
  eventNode: string;
  name: string;
  phys: string;
  uniq: string;
  sysfs: string;
  handlers: string[];
  version: string;
  supportedEventTypes: string[];
  keys: string[];
  absoluteAxes: string[];
  miscellaneous: string[];
  error: string | null;
}

export interface DescriptorItemView {
  offset: number;
  bytesHex: string;
  depth: number;
  description: string;
}

export interface InputFieldView {
  reportId: number;
  bitOffset: number;
  reportSize: number;
  reportCount: number;
  logicalMinimum: number;
  logicalMaximum: number;
  usages: string[];
  flags: string[];
}

export type HidrawAccess = 'ok' | 'permission-denied' | 'not-found' | 'error';

export interface HidrawInfo {
  node: string | null;
  access: HidrawAccess;
  error: string | null;
  driver: string | null;
  descriptorHex: string;
  descriptorItems: DescriptorItemView[];
  inputFields: InputFieldView[];
  rumbleReportId: number | null;
}

export interface ControllerInfo {
  hidDevicePath: string;
  name: string;
  bus: string;
  vendorId: string;
  productId: string;
  version: string;
  uniq: string;
  phys: string;
  inputDevices: InputDeviceInfo[];
  hidraw: HidrawInfo;
}

export interface NamedInputEvent {
  type: string;
  code: string;
  value: number;
  label: string | null;
}

export type AxisControl = 'left-x' | 'left-y' | 'right-x' | 'right-y' | 'l2' | 'r2' | 'dpad-x' | 'dpad-y';

export interface AxisSnapshot {
  code: string;
  control: AxisControl | null;
  label: string;
  raw: number;
  minimum: number | null;
  maximum: number | null;
  normalized: number | null;
}

export interface InputFrame {
  timestampMicroseconds: number;
  virtual: boolean;
  events: NamedInputEvent[];
  pressed: string[];
  gesture: string[];
  lastCombo: string[] | null;
  axes: AxisSnapshot[];
}

export interface DecodedReportValue {
  usage: string;
  value: number;
}

export interface HidReportView {
  receivedAtMilliseconds: number;
  reportId: number;
  bytesHex: string;
  values: DecodedReportValue[] | null;
  decodeError: string | null;
}

export interface Notice {
  level: 'info' | 'warning' | 'error';
  message: string;
}

export interface BatteryPoint {
  timeMilliseconds: number;
  percentage: number | null;
  connected: boolean;
}

export interface RumbleState {
  available: boolean;
  reason: string | null;
  strong: number;
  weak: number;
  active: boolean;
}

export interface HelperStatus {
  available: boolean;
  error: string | null;
}

export interface ActionsState {
  config: ActionConfig;
  configPath: string;
  configError: string | null;
  helper: HelperStatus;
}

export interface ActionResultView {
  action: string;
  ok: boolean;
  error: string | null;
}

export interface ActionFiringView {
  ruleId: string;
  ruleName: string;
  profile: string;
  manual: boolean;
  timeMilliseconds: number;
  results: ActionResultView[];
}

export type ServerMessage =
  | { type: 'bluetooth'; status: BluetoothStatus }
  | { type: 'controller'; controller: ControllerInfo | null }
  | { type: 'input'; frame: InputFrame }
  | { type: 'hidReport'; report: HidReportView }
  | { type: 'notice'; notice: Notice }
  | { type: 'battery'; history: BatteryPoint[] }
  | { type: 'rumble'; state: RumbleState }
  | { type: 'actions'; state: ActionsState }
  | { type: 'actionFired'; firing: ActionFiringView };
