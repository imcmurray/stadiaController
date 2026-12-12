// 🖥️ Browser side: renders the live controller diagram, combos, device details and raw HID data.
import type { ClientMessage } from '../shared/clientMessages.ts';
import type {
  AxisSnapshot, BluetoothStatus, ControllerInfo, HidReportView, InputFrame, Notice, ServerMessage,
} from '../shared/protocol.ts';
import { SessionRecorder } from '../shared/sessionRecorder.ts';
import { buttonLabel, STADIA_BUTTONS } from '../shared/stadiaLayout.ts';
import { actionsHandleFrame, initializeActions, recordFiring, renderActions } from './actionsView.ts';
import { batteryHistory, renderBattery, setBatteryHistory } from './batteryView.ts';
import { buttonStats, renderButtonTiming, resetButtonTiming, updateButtonTiming } from './buttonTimingView.ts';
import { create, element, formatClock } from './dom.ts';
import { renderGatt } from './gattView.ts';
import { initializePanels } from './panelsView.ts';
import { initializeRumble, renderRumble } from './rumbleView.ts';
import { renderSticks, resetSticks, updateSticks } from './sticksView.ts';
import { initializeVirtualController, resendVirtualInputAfterReconnect } from './virtualControllerView.ts';

const LOG_LIMIT = 300;
const NOTICE_LIMIT = 4;
const STICK_TRAVEL = 15;
const INFO_NOTICE_MILLISECONDS = 6000;
const SESSION_LIMITS = { frames: 50_000, reports: 50_000 };
const SLOW_REFRESH_MILLISECONDS = 250;
const BATTERY_REFRESH_MILLISECONDS = 30_000;

const ui = {
  diagramWrap: element<HTMLDivElement>('.diagram-wrap'),
  controllerName: element<HTMLSpanElement>('#controller-name'),
  comboCurrent: element<HTMLSpanElement>('#combo-current'),
  comboLast: element<HTMLSpanElement>('#combo-last'),
  axes: element<HTMLDivElement>('#axes'),
  log: element<HTMLOListElement>('#log'),
  logAxes: element<HTMLInputElement>('#log-axes'),
  logScan: element<HTMLInputElement>('#log-scan'),
  logClear: element<HTMLButtonElement>('#log-clear'),
  notices: element<HTMLDivElement>('#notices'),
  bluetoothDetails: element<HTMLDListElement>('#bluetooth-details'),
  controllerDetails: element<HTMLDListElement>('#controller-details'),
  inputDevices: element<HTMLDivElement>('#input-devices'),
  hidStatus: element<HTMLParagraphElement>('#hid-status'),
  hidRate: element<HTMLSpanElement>('#hid-rate'),
  hidLatest: element<HTMLPreElement>('#hid-latest'),
  hidValues: element<HTMLDivElement>('#hid-values'),
  hidFields: element<HTMLTableElement>('#hid-fields'),
  hidDescriptor: element<HTMLPreElement>('#hid-descriptor'),
};

const buttonElements = new Map(STADIA_BUTTONS.map((button) => [button, [...document.querySelectorAll<SVGElement>(`[data-button="${button}"]`)]]));
const triggerFills = new Map(['l2', 'r2'].map((trigger) => [trigger, element<SVGRectElement>(`[data-trigger-fill="${trigger}"]`)]));
const knobs = {
  left: element<SVGCircleElement>('[data-knob="left"]'),
  right: element<SVGCircleElement>('[data-knob="right"]'),
};
const TRIGGER_WIDTH = 120;

let bluetooth: BluetoothStatus | null = null;
let controller: ControllerInfo | null = null;
let serverConnected = false;
let pendingFrame: InputFrame | null = null;
let pendingReport: HidReportView | null = null;
let renderScheduled = false;
let lastLoggedCombo: string | null = null;
const reportTimes: number[] = [];
const recorder = new SessionRecorder(SESSION_LIMITS, Date.now());
let socket: WebSocket | null = null;

function send(message: ClientMessage): void {
  if (socket === null || socket.readyState !== WebSocket.OPEN) {
    showNotice({ level: 'warning', message: 'Not connected to the server; command not sent' });
    return;
  }
  socket.send(JSON.stringify(message));
}

// 🟢 Status chips ---------------------------------------------------------------

type ChipState = 'good' | 'warn' | 'bad' | 'pending';

function setChip(id: string, state: ChipState, value: string): void {
  const chip = element<HTMLLIElement>(`#chip-${id}`);
  chip.dataset['state'] = state;
  element<HTMLSpanElement>(`#chip-${id} .chip-value`).textContent = value;
}

function renderChips(): void {
  setChip('server', serverConnected ? 'good' : 'bad', serverConnected ? 'connected' : 'offline');

  if (bluetooth === null) {
    setChip('adapter', 'pending', '—');
    setChip('controller', 'pending', '—');
  } else if (!bluetooth.available) {
    setChip('adapter', 'bad', 'bluetoothd unavailable');
    setChip('controller', 'bad', 'unknown');
  } else {
    const adapter = bluetooth.adapters[0];
    setChip('adapter', adapter === undefined ? 'bad' : adapter.powered ? 'good' : 'warn',
      adapter === undefined ? 'no adapter' : adapter.powered ? 'on' : 'powered off');
    const device = bluetooth.devices[0];
    if (device === undefined) {
      setChip('controller', 'warn', 'not paired');
    } else if (device.connected) {
      const battery = device.batteryPercentage === null ? '' : ` · 🔋${device.batteryPercentage}%`;
      setChip('controller', 'good', `connected${battery}`);
    } else {
      setChip('controller', 'warn', device.paired ? 'paired, not connected' : 'seen, not paired');
    }
  }

  if (controller === null) {
    setChip('input', 'pending', 'waiting');
    setChip('hidraw', 'pending', '—');
    return;
  }
  const failed = controller.inputDevices.filter((device) => device.error !== null).length;
  setChip('input', failed > 0 ? 'bad' : 'good', failed > 0 ? `${failed} unreadable` : `${controller.inputDevices.length} device(s)`);
  const hidrawText = { ok: 'streaming', 'permission-denied': 'permission denied', 'not-found': 'not found', error: 'error' } as const;
  setChip('hidraw', controller.hidraw.access === 'ok' ? 'good' : 'warn', hidrawText[controller.hidraw.access]);
}

// 📋 Detail lists ---------------------------------------------------------------

type DetailValue = string | number | boolean | null | Node;

function fillDetails(list: HTMLDListElement, entries: [string, DetailValue][]): void {
  list.replaceChildren();
  for (const [label, value] of entries) {
    const term = create('dt', undefined, label);
    const description = create('dd');
    if (value instanceof Node) {
      description.append(value);
    } else if (typeof value === 'boolean') {
      description.className = value ? 'good' : 'bad';
      description.textContent = value ? 'yes' : 'no';
    } else {
      description.textContent = value === null || value === '' ? '—' : String(value);
    }
    list.append(term, description);
  }
}

function mono(text: string): HTMLSpanElement {
  return create('span', 'mono', text);
}

function tags(values: readonly string[]): HTMLDivElement {
  const container = create('div', 'tags');
  if (values.length === 0) {
    container.textContent = '—';
  }
  for (const value of values) {
    container.append(create('span', 'tag', value));
  }
  return container;
}

const APPEARANCES = new Map([[961, 'Keyboard'], [962, 'Mouse'], [963, 'Joystick'], [964, 'Gamepad']]);

function describeModalias(modalias: string | null): string | null {
  if (modalias === null) return null;
  const match = /^(\w+):v([0-9A-F]{4})p([0-9A-F]{4})d([0-9A-F]{4})$/i.exec(modalias);
  if (match === null) return modalias;
  const [, source, vendor, product, version] = match;
  return `${modalias} → ${source} vendor 0x${vendor} product 0x${product} version 0x${version}`;
}

function renderBluetooth(): void {
  if (bluetooth === null) {
    fillDetails(ui.bluetoothDetails, [['Status', 'Waiting for server…']]);
    return;
  }
  if (!bluetooth.available) {
    fillDetails(ui.bluetoothDetails, [['BlueZ', bluetooth.error], ['Fix', mono('sudo systemctl enable --now bluetooth')]]);
    return;
  }
  const adapter = bluetooth.adapters[0];
  const adapterEntries: [string, DetailValue][] = adapter === undefined
    ? [['Adapter', 'none found']]
    : [['Adapter', `${adapter.name ?? '—'} (${adapter.address})`], ['Powered', adapter.powered], ['Scanning', adapter.discovering]];
  const device = bluetooth.devices[0];
  if (device === undefined) {
    fillDetails(ui.bluetoothDetails, [...adapterEntries, ['Stadia controller', 'not known to BlueZ yet — pair it first']]);
    return;
  }
  fillDetails(ui.bluetoothDetails, [
    ['Name', device.name],
    ['Alias', device.alias],
    ['Address', mono(`${device.address}${device.addressType === null ? '' : ` (${device.addressType})`}`)],
    ['Connected', device.connected],
    ['Paired', device.paired],
    ['Bonded', device.bonded],
    ['Trusted', device.trusted],
    ['Services resolved', device.servicesResolved],
    ['Battery', device.batteryPercentage === null ? null : `${device.batteryPercentage}%`],
    ['Signal (RSSI)', device.rssi === null ? 'only reported while scanning' : `${device.rssi} dBm`],
    ['TX power', device.txPower === null ? null : `${device.txPower} dBm`],
    ['Appearance', device.appearance === null ? null : `${APPEARANCES.get(device.appearance) ?? 'Unknown'} (0x${device.appearance.toString(16).padStart(4, '0')})`],
    ['Icon', device.icon],
    ['Class', device.deviceClass === null ? null : `0x${device.deviceClass.toString(16).padStart(6, '0')}`],
    ['Modalias', describeModalias(device.modalias)],
    ['Services', tags(device.services.map((service) => service.name ?? service.uuid))],
    ['D-Bus path', mono(device.objectPath)],
    ...adapterEntries,
  ]);
}

function renderController(): void {
  ui.diagramWrap.dataset['empty'] = String(controller === null);
  ui.controllerName.textContent = controller === null ? 'No controller' : controller.name;
  if (controller === null) {
    fillDetails(ui.controllerDetails, [['Status', 'No input device named "Stadia…" or with ids 18D1:9400']]);
    ui.inputDevices.replaceChildren();
    renderHidInfo();
    renderFrame(emptyFrame());
    return;
  }
  fillDetails(ui.controllerDetails, [
    ['Name', controller.name],
    ['Bus', controller.bus],
    ['Vendor', controller.vendorId === '0x0000' ? '0x0000 (not reported over Bluetooth LE; see Modalias)' : controller.vendorId],
    ['Product', controller.productId],
    ['Version', controller.version],
    ['Unique ID', mono(controller.uniq)],
    ['Physical', mono(controller.phys)],
    ['HID driver', controller.hidraw.driver],
    ['HID device', mono(controller.hidDevicePath)],
  ]);
  ui.inputDevices.replaceChildren(...controller.inputDevices.map((device) => {
    const section = create('div', 'input-device');
    section.append(create('h3', undefined, `${device.name} — ${device.eventNode}`));
    const list = create('dl', 'details');
    fillDetails(list, [
      ['Status', device.error === null ? 'reading' : device.error],
      ['Handlers', device.handlers.join(', ')],
      ['Event types', tags(device.supportedEventTypes)],
      ['Buttons / keys', tags(device.keys)],
      ['Axes', tags(device.absoluteAxes)],
      ['Misc', tags(device.miscellaneous)],
      ['sysfs', mono(device.sysfs)],
    ]);
    section.append(list);
    return section;
  }));
  renderHidInfo();
}

function renderHidInfo(): void {
  ui.hidLatest.textContent = '';
  ui.hidValues.replaceChildren();
  ui.hidRate.textContent = '';
  if (controller === null) {
    ui.hidStatus.textContent = 'Connect a controller to see its raw HID reports.';
    ui.hidFields.replaceChildren();
    ui.hidDescriptor.textContent = '';
    return;
  }
  const hidraw = controller.hidraw;
  const statusText = {
    ok: `Reading ${hidraw.node}. Press anything to see reports.`,
    'permission-denied': `${hidraw.node} is root-only. Install the udev rule from this repo (see the notice above), then reconnect the controller.`,
    'not-found': 'No hidraw node belongs to this controller.',
    error: `${hidraw.node}: ${hidraw.error}`,
  } as const;
  ui.hidStatus.textContent = statusText[hidraw.access];

  const header = create('tr');
  for (const title of ['Report', 'Bit', 'Size × Count', 'Logical range', 'Flags', 'Usages']) {
    header.append(create('th', undefined, title));
  }
  ui.hidFields.replaceChildren(header, ...hidraw.inputFields.map((field) => {
    const row = create('tr');
    for (const cell of [
      String(field.reportId), String(field.bitOffset), `${field.reportSize} × ${field.reportCount}`,
      `${field.logicalMinimum} … ${field.logicalMaximum}`, field.flags.join(','), field.usages.join(', ') || '(padding)',
    ]) {
      row.append(create('td', undefined, cell));
    }
    return row;
  }));
  ui.hidDescriptor.textContent = [
    `${hidraw.descriptorHex.split(' ').length} bytes`,
    '',
    ...hidraw.descriptorItems.map((item) =>
      `${item.offset.toString(16).padStart(4, '0')}  ${item.bytesHex.padEnd(15)}  ${'  '.repeat(item.depth)}${item.description}`),
  ].join('\n');
}

// 🎮 Live input -----------------------------------------------------------------

function emptyFrame(): InputFrame {
  return { timestampMicroseconds: 0, virtual: false, events: [], pressed: [], gesture: [], lastCombo: null, axes: [] };
}

function comboKeys(buttons: readonly string[] | null, placeholder: string): Node[] {
  if (buttons === null || buttons.length === 0) {
    return [create('span', 'muted', placeholder)];
  }
  return buttons.flatMap((button, index) => {
    const key = create('span', 'key', buttonLabel(button));
    return index === 0 ? [key] : [create('span', 'plus', '+'), key];
  });
}

function axisValue(axes: readonly AxisSnapshot[], control: AxisSnapshot['control']): number {
  return axes.find((axis) => axis.control === control)?.normalized ?? 0;
}

function renderAxes(axes: readonly AxisSnapshot[]): void {
  ui.axes.replaceChildren(...axes.map((axis) => {
    const container = create('div', 'axis');
    const head = create('div', 'axis-head');
    head.append(create('span', undefined, axis.label), create('span', 'muted', `${axis.raw}${axis.minimum === null ? '' : ` / ${axis.minimum}…${axis.maximum}`}`));
    const bar = create('div', 'axis-bar');
    const fill = create('span');
    const normalized = axis.normalized ?? 0;
    if (axis.control !== null && ['l2', 'r2'].includes(axis.control)) {
      fill.style.left = '0';
      fill.style.width = `${normalized * 100}%`;
    } else {
      fill.style.left = `${50 + Math.min(normalized, 0) * 50}%`;
      fill.style.width = `${Math.abs(normalized) * 50}%`;
    }
    bar.append(fill);
    container.append(head, bar);
    return container;
  }));
}

function renderFrame(frame: InputFrame): void {
  const pressed = new Set(frame.pressed);
  for (const [button, nodes] of buttonElements) {
    for (const node of nodes) {
      node.classList.toggle('pressed', pressed.has(button));
    }
  }
  for (const [trigger, fill] of triggerFills) {
    fill.setAttribute('width', String(axisValue(frame.axes, trigger as AxisSnapshot['control']) * TRIGGER_WIDTH));
  }
  knobs.left.setAttribute('transform', `translate(${axisValue(frame.axes, 'left-x') * STICK_TRAVEL} ${axisValue(frame.axes, 'left-y') * STICK_TRAVEL})`);
  knobs.right.setAttribute('transform', `translate(${axisValue(frame.axes, 'right-x') * STICK_TRAVEL} ${axisValue(frame.axes, 'right-y') * STICK_TRAVEL})`);
  ui.comboCurrent.replaceChildren(...comboKeys(frame.pressed, 'nothing'));
  ui.comboLast.replaceChildren(...comboKeys(frame.lastCombo, '—'));
  renderAxes(frame.axes);
}

// 🧾 Event log ------------------------------------------------------------------

function appendLog(milliseconds: number, text: string, className?: string): void {
  ui.log.querySelector('.log-empty')?.remove();
  const item = create('li');
  item.append(create('span', 'time', formatClock(milliseconds, true)), create('span', className, text));
  ui.log.prepend(item);
  while (ui.log.children.length > LOG_LIMIT) {
    ui.log.lastElementChild?.remove();
  }
}

function showEmptyLog(): void {
  ui.log.replaceChildren(create('li', 'log-empty', 'Press a button on the controller — every press, release and combo appears here.'));
}

function logFrame(frame: InputFrame): void {
  const milliseconds = frame.timestampMicroseconds / 1000;
  for (const event of frame.events) {
    const name = `${event.label === null ? event.code : `${event.label} (${event.code})`}${frame.virtual ? ' 🖱️' : ''}`;
    if (event.type === 'EV_KEY' && event.value !== 2) {
      appendLog(milliseconds, `${event.value === 1 ? '▼' : '▲'} ${name} ${event.value === 1 ? 'pressed' : 'released'}`, event.value === 1 ? 'press' : undefined);
    } else if (event.type === 'EV_ABS' && (event.code.startsWith('ABS_HAT') || ui.logAxes.checked)) {
      appendLog(milliseconds, `↔ ${name} = ${event.value}`);
    } else if (event.type === 'EV_MSC' && ui.logScan.checked) {
      appendLog(milliseconds, `# ${event.code} 0x${(event.value >>> 0).toString(16)}${event.label === null ? '' : ` → ${event.label}`}`);
    } else if (event.type === 'EV_SYN') {
      appendLog(milliseconds, `⚠ ${event.code}: the kernel dropped events`, 'press');
    }
  }
  const combo = frame.lastCombo === null ? null : frame.lastCombo.map(buttonLabel).join(' + ');
  if (frame.pressed.length === 0 && combo !== null && combo !== lastLoggedCombo && frame.lastCombo !== null && frame.lastCombo.length > 1) {
    appendLog(milliseconds, `★ Combo: ${combo}`, 'combo-entry');
  }
  lastLoggedCombo = frame.pressed.length === 0 ? combo : null;
}

// 📦 Raw HID --------------------------------------------------------------------

function renderReport(report: HidReportView): void {
  ui.hidLatest.textContent = `Report ${report.reportId}: ${report.bytesHex}`;
  if (report.values === null) {
    ui.hidValues.replaceChildren(create('span', 'bad', report.decodeError ?? 'Could not decode'));
    return;
  }
  ui.hidValues.replaceChildren(...report.values.map((value) => {
    const isButton = value.usage.startsWith('Button') || value.usage.startsWith('AC ') || value.usage === 'Menu';
    return create('span', `tag${isButton && value.value !== 0 ? ' active' : ''}`, `${value.usage} ${value.value}`);
  }));
}

function trackReportRate(milliseconds: number): void {
  reportTimes.push(milliseconds);
  while ((reportTimes[0] ?? milliseconds) < milliseconds - 1000) {
    reportTimes.shift();
  }
}

// 🔔 Notices --------------------------------------------------------------------

function showNotice(notice: Notice): void {
  const item = create('div', 'notice');
  item.dataset['level'] = notice.level;
  const dismiss = create('button', undefined, 'Dismiss');
  dismiss.type = 'button';
  dismiss.addEventListener('click', () => item.remove());
  item.append(create('span', undefined, notice.message), dismiss);
  ui.notices.prepend(item);
  while (ui.notices.children.length > NOTICE_LIMIT) {
    ui.notices.lastElementChild?.remove();
  }
  if (notice.level === 'info') {
    setTimeout(() => item.remove(), INFO_NOTICE_MILLISECONDS);
  }
}

// 🔌 WebSocket ------------------------------------------------------------------

function scheduleRender(): void {
  if (renderScheduled) return;
  renderScheduled = true;
  requestAnimationFrame(() => {
    renderScheduled = false;
    if (pendingFrame !== null) {
      renderFrame(pendingFrame);
      renderSticks();
      renderButtonTiming();
      pendingFrame = null;
    }
    if (pendingReport !== null) {
      renderReport(pendingReport);
      pendingReport = null;
    }
    ui.hidRate.textContent = reportTimes.length === 0 ? '' : `${reportTimes.length} reports/s`;
  });
}

function handleMessage(message: ServerMessage): void {
  switch (message.type) {
    case 'bluetooth':
      bluetooth = message.status;
      renderBluetooth();
      renderGatt(bluetooth);
      renderChips();
      return;
    case 'controller':
      controller = message.controller;
      renderController();
      renderChips();
      return;
    case 'input':
      logFrame(message.frame);
      recorder.addFrame(message.frame);
      updateSticks(message.frame);
      updateButtonTiming(message.frame);
      actionsHandleFrame(message.frame);
      pendingFrame = message.frame;
      scheduleRender();
      return;
    case 'hidReport':
      trackReportRate(message.report.receivedAtMilliseconds);
      recorder.addReport(message.report);
      pendingReport = message.report;
      scheduleRender();
      return;
    case 'notice':
      showNotice(message.notice);
      return;
    case 'battery':
      setBatteryHistory(message.history);
      return;
    case 'rumble':
      renderRumble(message.state);
      return;
    case 'actions':
      renderActions(message.state);
      return;
    case 'actionFired': {
      const failures = message.firing.results.filter((result) => !result.ok);
      appendLog(
        message.firing.timeMilliseconds,
        `🎬 ${message.firing.manual ? 'Tested' : 'Action'}: ${message.firing.ruleName}${failures.length === 0 ? ' ✓' : ` ✗ ${failures.map((failure) => `${failure.action}: ${failure.error}`).join('; ')}`}`,
        failures.length === 0 ? 'action-entry' : 'action-failed',
      );
      recordFiring(message.firing);
      return;
    }
  }
}

function connect(attempt: number): void {
  const token = element<HTMLMetaElement>('meta[name="stadia-token"]').content;
  const current = new WebSocket(`ws://${location.host}/ws?token=${encodeURIComponent(token)}`);
  socket = current;
  current.addEventListener('open', () => {
    serverConnected = true;
    attempt = 0;
    resendVirtualInputAfterReconnect();
    renderChips();
  });
  current.addEventListener('message', (event) => {
    handleMessage(JSON.parse(String(event.data)) as ServerMessage);
  });
  current.addEventListener('close', () => {
    serverConnected = false;
    controller = null;
    renderController();
    renderChips();
    renderRumble({ available: false, reason: 'Server offline', strong: 0, weak: 0, active: false });
    setTimeout(() => connect(attempt + 1), Math.min(5000, 500 * 2 ** attempt));
  });
}

// 💾 Session export -------------------------------------------------------------

function exportSession(): void {
  const now = Date.now();
  const session = recorder.export(now, { controller, bluetooth, batteryHistory: batteryHistory(), buttonStats: buttonStats() });
  const blob = new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = create('a');
  link.href = url;
  link.download = `stadia-session-${new Date(now).toISOString().replace(/[:.]/g, '-')}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showNotice({ level: 'info', message: `Exported ${session.frames.length} input frames and ${session.hidReports.length} HID reports` });
}

ui.logClear.addEventListener('click', showEmptyLog);
element<HTMLButtonElement>('#export-session').addEventListener('click', exportSession);
element<HTMLButtonElement>('#sticks-reset').addEventListener('click', resetSticks);
element<HTMLButtonElement>('#timing-reset').addEventListener('click', resetButtonTiming);
element<HTMLButtonElement>('#gatt-refresh').addEventListener('click', () => send({ type: 'refreshGatt' }));
initializeRumble(send);
initializePanels();
initializeActions(send);
initializeVirtualController(send);
setInterval(() => {
  renderSticks();
  renderButtonTiming();
}, SLOW_REFRESH_MILLISECONDS);
setInterval(renderBattery, BATTERY_REFRESH_MILLISECONDS);
showEmptyLog();
renderSticks();
renderButtonTiming();
renderGatt(null);
renderBattery();
renderRumble({ available: false, reason: 'Waiting for server', strong: 0, weak: 0, active: false });
renderBluetooth();
renderController();
renderChips();
connect(0);
