// 🎬 Combo actions panel: profiles, rule list and an inline rule editor with combo recording.
import {
  describeAction, describeTrigger, DOUBLE_TAP_MILLISECONDS_RANGE, HOLD_MILLISECONDS_RANGE, MEDIA_COMMANDS,
  parseActionConfig, type Action, type ActionConfig, type Profile, type Rule, type Trigger,
} from '../shared/actionConfig.ts';
import type { ClientMessage } from '../shared/clientMessages.ts';
import { parseKeyboardShortcut } from '../shared/keyboardShortcut.ts';
import type { ActionFiringView, ActionsState, InputFrame } from '../shared/protocol.ts';
import { BUTTON_LABELS, isStadiaButton, STADIA_BUTTONS, type StadiaButton } from '../shared/stadiaLayout.ts';
import { create, element, formatClock } from './dom.ts';

interface Draft {
  profile: string;
  rule: Rule;
  isNew: boolean;
}

interface FiringStats {
  count: number;
  lastMilliseconds: number;
  ok: boolean;
}

const ACTION_KINDS: { kind: Action['kind']; label: string }[] = [
  { kind: 'keys', label: 'Press keys' },
  { kind: 'media', label: 'Media control' },
  { kind: 'notify', label: 'Show notification' },
  { kind: 'command', label: 'Run command' },
  { kind: 'rumble', label: 'Rumble' },
  { kind: 'switchProfile', label: 'Switch profile' },
];
const MEDIA_LABELS: Record<(typeof MEDIA_COMMANDS)[number], string> = { playPause: 'Play / pause', next: 'Next track', previous: 'Previous track', stop: 'Stop' };

const ui = {
  enabled: element<HTMLInputElement>('#actions-enabled'),
  profile: element<HTMLSelectElement>('#actions-profile'),
  modifier: element<HTMLSelectElement>('#actions-modifier'),
  status: element<HTMLDivElement>('#actions-status'),
  rules: element<HTMLDivElement>('#actions-rules'),
  editor: element<HTMLDivElement>('#actions-editor'),
  profileTools: element<HTMLDivElement>('#actions-profile-tools'),
  addRule: element<HTMLButtonElement>('#actions-add-rule'),
  newProfile: element<HTMLButtonElement>('#actions-new-profile'),
  deleteProfile: element<HTMLButtonElement>('#actions-delete-profile'),
};

let send: (message: ClientMessage) => void = () => {
  throw new Error('Actions panel used before initializeActions');
};
let state: ActionsState | null = null;
let draft: Draft | null = null;
let draftError: string | null = null;
let recording = false;
let recordedButtons: string[] = [];
const stats = new Map<string, FiringStats>();

function clone<T>(value: T): T {
  return structuredClone(value);
}

function viewedProfile(config: ActionConfig): Profile {
  const name = ui.profile.value || config.activeProfile;
  const profile = config.profiles.find((candidate) => candidate.name === name) ?? config.profiles[0];
  if (profile === undefined) {
    throw new Error('Action configuration has no profiles');
  }
  return profile;
}

// 💾 Validate locally with the same parser the server uses, then send.
function submit(config: ActionConfig): string | null {
  try {
    send({ type: 'saveActionConfig', config: parseActionConfig(config) as unknown as Record<string, unknown> });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function newRuleId(): string {
  return `rule-${crypto.randomUUID().slice(0, 8)}`;
}

function defaultAction(kind: Action['kind'], config: ActionConfig): Action {
  switch (kind) {
    case 'keys': return { kind, shortcut: 'Ctrl+Alt+T' };
    case 'media': return { kind, command: 'playPause' };
    case 'notify': return { kind, title: 'Stadia', body: '' };
    case 'command': return { kind, program: 'xdg-open', arguments: ['https://example.com'] };
    case 'rumble': return { kind, strength: 0.35, milliseconds: 80 };
    case 'switchProfile': return { kind, profile: config.profiles[0]?.name ?? 'Desktop' };
  }
}

function defaultTrigger(kind: Trigger['kind'], buttons: StadiaButton[]): Trigger {
  const first = buttons[0] ?? 'a';
  switch (kind) {
    case 'combo': return { kind, buttons: buttons.length === 0 ? ['a'] : buttons.slice(0, 4) };
    case 'hold': return { kind, button: first, milliseconds: 800 };
    case 'doubleTap': return { kind, button: first, withinMilliseconds: 400 };
  }
}

function triggerButtons(trigger: Trigger): StadiaButton[] {
  return trigger.kind === 'combo' ? trigger.buttons : [trigger.button];
}

// 🧾 Rendering --------------------------------------------------------------------

function option(value: string, label: string, selected: boolean): HTMLOptionElement {
  const node = create('option', undefined, label);
  node.value = value;
  node.selected = selected;
  return node;
}

function renderHeader(config: ActionConfig, profile: Profile): void {
  ui.enabled.checked = config.enabled;
  ui.profile.replaceChildren(...config.profiles.map((candidate) =>
    option(candidate.name, `${candidate.name}${candidate.name === config.activeProfile ? ' (active)' : ''}`, candidate.name === profile.name)));
  ui.modifier.replaceChildren(
    option('', 'No modifier (any combo)', profile.modifier === null),
    ...STADIA_BUTTONS.map((button) => option(button, `Hold ${BUTTON_LABELS[button]}`, profile.modifier === button)),
  );
  ui.deleteProfile.disabled = config.profiles.length <= 1;
}

function renderStatus(current: ActionsState): void {
  const lines: HTMLElement[] = [];
  if (current.configError !== null) {
    lines.push(create('p', 'bad', `⚠ Config file has an error, so actions are off until you save from here: ${current.configError}`));
  }
  lines.push(current.helper.available
    ? create('p', 'muted', '⌨️ Virtual keyboard ready')
    : create('p', 'warn-text', `⌨️ Key actions unavailable: ${current.helper.error ?? 'unknown'}`));
  lines.push(create('p', 'muted small', `Saved in ${current.configPath}`));
  ui.status.replaceChildren(...lines);
}

function ruleRow(config: ActionConfig, profile: Profile, rule: Rule): HTMLElement {
  const row = create('div', `rule-row${rule.enabled ? '' : ' disabled'}`);
  const toggle = create('input');
  toggle.type = 'checkbox';
  toggle.checked = rule.enabled;
  toggle.title = rule.enabled ? 'Disable rule' : 'Enable rule';
  toggle.setAttribute('aria-label', `Enable ${rule.name}`);
  toggle.addEventListener('change', () => {
    const next = clone(config);
    const target = next.profiles.find((candidate) => candidate.name === profile.name)?.rules.find((candidate) => candidate.id === rule.id);
    if (target === undefined) throw new Error(`Rule ${rule.id} vanished`);
    target.enabled = toggle.checked;
    submit(next);
  });

  const text = create('div', 'rule-text');
  text.append(
    create('div', 'rule-name', rule.name),
    create('div', 'rule-trigger', describeTrigger(rule.trigger, profile.modifier)),
    create('div', 'rule-actions muted', rule.actions.map(describeAction).join(' · ')),
  );
  const ruleStats = stats.get(rule.id);
  if (ruleStats !== undefined) {
    text.append(create('div', `rule-stats ${ruleStats.ok ? 'muted' : 'bad'}`, `${ruleStats.ok ? 'Fired' : 'Failed'} ${ruleStats.count}× · last ${formatClock(ruleStats.lastMilliseconds, false)}`));
  }

  const buttons = create('div', 'rule-buttons');
  const test = create('button', undefined, '▶ Test');
  test.type = 'button';
  test.title = 'Run this rule\'s actions now';
  test.addEventListener('click', () => send({ type: 'runRule', ruleId: rule.id }));
  const edit = create('button', undefined, 'Edit');
  edit.type = 'button';
  edit.addEventListener('click', () => {
    draft = { profile: profile.name, rule: clone(rule), isNew: false };
    draftError = null;
    render();
  });
  buttons.append(test, edit);
  row.append(toggle, text, buttons);
  return row;
}

function renderRules(config: ActionConfig, profile: Profile): void {
  if (profile.rules.length === 0) {
    ui.rules.replaceChildren(create('p', 'muted', 'No rules in this profile yet. Add one to turn a button combo into an action.'));
    return;
  }
  ui.rules.replaceChildren(...profile.rules.map((rule) => ruleRow(config, profile, rule)));
}

function field(label: string, control: HTMLElement, hint?: string): HTMLElement {
  const wrapper = create('label', 'editor-field');
  wrapper.append(create('span', 'editor-label', label), control);
  if (hint !== undefined) wrapper.append(create('span', 'muted small', hint));
  return wrapper;
}

function textInput(value: string, onInput: (value: string) => void, placeholder = ''): HTMLInputElement {
  const input = create('input');
  input.type = 'text';
  input.value = value;
  input.placeholder = placeholder;
  input.addEventListener('input', () => onInput(input.value));
  return input;
}

function numberInput(value: number, minimum: number, maximum: number, onInput: (value: number) => void): HTMLInputElement {
  const input = create('input');
  input.type = 'number';
  input.min = String(minimum);
  input.max = String(maximum);
  input.value = String(value);
  input.addEventListener('input', () => onInput(Number(input.value)));
  return input;
}

function select(options: { value: string; label: string }[], value: string, onChange: (value: string) => void): HTMLSelectElement {
  const node = create('select');
  node.replaceChildren(...options.map((entry) => option(entry.value, entry.label, entry.value === value)));
  node.addEventListener('change', () => onChange(node.value));
  return node;
}

function actionEditor(config: ActionConfig, current: Draft, action: Action, index: number): HTMLElement {
  const box = create('div', 'action-editor');
  const replace = (next: Action) => {
    current.rule.actions[index] = next;
    render();
  };
  const header = create('div', 'action-editor-header');
  header.append(select(ACTION_KINDS.map((entry) => ({ value: entry.kind, label: entry.label })), action.kind, (kind) => replace(defaultAction(kind as Action['kind'], config))));
  const remove = create('button', undefined, 'Remove');
  remove.type = 'button';
  remove.disabled = current.rule.actions.length <= 1;
  remove.addEventListener('click', () => {
    current.rule.actions.splice(index, 1);
    render();
  });
  header.append(remove);
  box.append(header);

  switch (action.kind) {
    case 'keys': {
      const feedback = create('span', 'muted small');
      const update = (value: string) => {
        action.shortcut = value;
        try {
          feedback.textContent = `→ ${parseKeyboardShortcut(value).normalized}`;
          feedback.className = 'muted small';
        } catch (error) {
          feedback.textContent = error instanceof Error ? error.message : String(error);
          feedback.className = 'bad small';
        }
      };
      const input = textInput(action.shortcut, update, 'Ctrl+Alt+T, Super, VolumeUp, Print…');
      box.append(field('Shortcut', input), feedback);
      update(action.shortcut);
      break;
    }
    case 'media':
      box.append(field('Command', select(MEDIA_COMMANDS.map((command) => ({ value: command, label: MEDIA_LABELS[command] })), action.command, (value) => {
        action.command = value as typeof action.command;
      })));
      break;
    case 'notify':
      box.append(field('Title', textInput(action.title, (value) => { action.title = value; })), field('Body', textInput(action.body, (value) => { action.body = value; })));
      break;
    case 'command':
      box.append(
        field('Program', textInput(action.program, (value) => { action.program = value; }, 'firefox')),
        field('Arguments', textInput(action.arguments.join(' '), (value) => { action.arguments = value.split(/\s+/).filter((part) => part !== ''); }, 'space separated'), 'Runs directly, not through a shell.'),
      );
      break;
    case 'rumble':
      box.append(
        field('Strength %', numberInput(Math.round(action.strength * 100), 0, 100, (value) => { action.strength = value / 100; })),
        field('Duration ms', numberInput(action.milliseconds, 1, 10_000, (value) => { action.milliseconds = value; })),
      );
      break;
    case 'switchProfile':
      box.append(field('Profile', select(config.profiles.map((profile) => ({ value: profile.name, label: profile.name })), action.profile, (value) => { action.profile = value; })));
      break;
  }
  return box;
}

function buttonPicker(current: Draft, modifier: StadiaButton | null): HTMLElement {
  const picker = create('div', 'button-picker');
  const selected = triggerButtons(current.rule.trigger);
  for (const button of STADIA_BUTTONS.filter((candidate) => candidate !== modifier)) {
    const chip = create('button', `chip${selected.includes(button) ? ' selected' : ''}`, BUTTON_LABELS[button]);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(selected.includes(button)));
    chip.addEventListener('click', () => {
      const trigger = current.rule.trigger;
      if (trigger.kind === 'combo') {
        trigger.buttons = trigger.buttons.includes(button) ? trigger.buttons.filter((entry) => entry !== button) : [...trigger.buttons, button];
      } else {
        trigger.button = button;
      }
      render();
    });
    picker.append(chip);
  }
  return picker;
}

function renderEditor(config: ActionConfig): void {
  if (draft === null) {
    ui.editor.hidden = true;
    ui.editor.replaceChildren();
    return;
  }
  const current = draft;
  const profile = config.profiles.find((candidate) => candidate.name === current.profile);
  if (profile === undefined) {
    draft = null;
    renderEditor(config);
    return;
  }
  ui.editor.hidden = false;
  const trigger = current.rule.trigger;

  const record = create('button', recording ? 'primary' : undefined, recording ? '● Recording… press buttons, then let go' : '⏺ Record from controller');
  record.type = 'button';
  record.addEventListener('click', () => {
    recording = !recording;
    recordedButtons = [];
    render();
  });

  const triggerFields: HTMLElement[] = [
    field('Trigger', select([
      { value: 'combo', label: 'Combo (pressed together)' },
      { value: 'hold', label: 'Hold a button' },
      { value: 'doubleTap', label: 'Double-tap a button' },
    ], trigger.kind, (kind) => {
      current.rule.trigger = defaultTrigger(kind as Trigger['kind'], triggerButtons(trigger));
      render();
    })),
  ];
  if (trigger.kind === 'hold') {
    triggerFields.push(field('Hold for ms', numberInput(trigger.milliseconds, HOLD_MILLISECONDS_RANGE.minimum, HOLD_MILLISECONDS_RANGE.maximum, (value) => { trigger.milliseconds = value; })));
  } else if (trigger.kind === 'doubleTap') {
    triggerFields.push(field('Within ms', numberInput(trigger.withinMilliseconds, DOUBLE_TAP_MILLISECONDS_RANGE.minimum, DOUBLE_TAP_MILLISECONDS_RANGE.maximum, (value) => { trigger.withinMilliseconds = value; })));
  }

  const actionsList = create('div', 'action-list');
  current.rule.actions.forEach((action, index) => actionsList.append(actionEditor(config, current, action, index)));
  const addAction = create('button', undefined, '＋ Add action');
  addAction.type = 'button';
  addAction.disabled = current.rule.actions.length >= 8;
  addAction.addEventListener('click', () => {
    current.rule.actions.push(defaultAction('rumble', config));
    render();
  });

  const save = create('button', 'primary', current.isNew ? 'Add rule' : 'Save rule');
  save.type = 'button';
  save.addEventListener('click', () => {
    const next = clone(config);
    const target = next.profiles.find((candidate) => candidate.name === current.profile);
    if (target === undefined) throw new Error(`Profile ${current.profile} vanished`);
    const index = target.rules.findIndex((candidate) => candidate.id === current.rule.id);
    if (index === -1) target.rules.push(current.rule);
    else target.rules[index] = current.rule;
    draftError = submit(next);
    if (draftError === null) {
      draft = null;
      recording = false;
    }
    render();
  });
  const cancel = create('button', undefined, 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', () => {
    draft = null;
    draftError = null;
    recording = false;
    render();
  });
  const footer = create('div', 'button-row');
  footer.append(save, cancel);
  if (!current.isNew) {
    const remove = create('button', 'danger', 'Delete rule');
    remove.type = 'button';
    remove.addEventListener('click', () => {
      const next = clone(config);
      const target = next.profiles.find((candidate) => candidate.name === current.profile);
      if (target === undefined) throw new Error(`Profile ${current.profile} vanished`);
      target.rules = target.rules.filter((candidate) => candidate.id !== current.rule.id);
      draftError = submit(next);
      if (draftError === null) draft = null;
      render();
    });
    footer.append(remove);
  }

  ui.editor.replaceChildren(
    create('h3', undefined, current.isNew ? `New rule in ${current.profile}` : `Edit “${current.rule.name}”`),
    field('Name', textInput(current.rule.name, (value) => { current.rule.name = value; })),
    ...triggerFields,
    create('div', 'editor-label', trigger.kind === 'combo' ? 'Buttons (up to 4)' : 'Button'),
    buttonPicker(current, profile.modifier),
    record,
    create('p', 'muted small', trigger.kind === 'combo' && trigger.buttons.length === 0 ? 'Pick or record at least one button.' : `Fires on: ${describeTrigger(trigger, profile.modifier)}`),
    create('div', 'editor-label', 'Actions (run in order)'),
    actionsList,
    addAction,
    ...(draftError === null ? [] : [create('p', 'bad', draftError)]),
    footer,
  );
}

function render(): void {
  if (state === null) return;
  const config = state.config;
  const profile = viewedProfile(config);
  renderHeader(config, profile);
  renderStatus(state);
  renderRules(config, profile);
  renderEditor(config);
}

// 🔌 Wiring -----------------------------------------------------------------------

export function renderActions(next: ActionsState): void {
  state = next;
  render();
}

export function recordFiring(firing: ActionFiringView): void {
  const previous = stats.get(firing.ruleId);
  stats.set(firing.ruleId, {
    count: (previous?.count ?? 0) + 1,
    lastMilliseconds: firing.timeMilliseconds,
    ok: firing.results.every((result) => result.ok),
  });
  render();
}

// ⏺ While recording, collect every button held during one gesture and use it when all are released.
export function actionsHandleFrame(frame: InputFrame): void {
  if (!recording || draft === null || state === null) return;
  const profile = state.config.profiles.find((candidate) => candidate.name === draft?.profile);
  const held = frame.pressed.filter((button) => button !== profile?.modifier && isStadiaButton(button));
  for (const button of held) {
    if (!recordedButtons.includes(button)) recordedButtons.push(button);
  }
  if (held.length === 0 && recordedButtons.length > 0) {
    const buttons = recordedButtons.filter(isStadiaButton);
    draft.rule.trigger = draft.rule.trigger.kind === 'combo'
      ? { kind: 'combo', buttons: buttons.slice(0, 4) }
      : defaultTrigger(draft.rule.trigger.kind, buttons);
    recording = false;
    recordedButtons = [];
    render();
  }
}

export function initializeActions(sender: (message: ClientMessage) => void): void {
  send = sender;
  ui.enabled.addEventListener('change', () => {
    if (state === null) return;
    submit({ ...clone(state.config), enabled: ui.enabled.checked });
  });
  ui.profile.addEventListener('change', () => {
    if (state === null) return;
    draft = null;
    submit({ ...clone(state.config), activeProfile: ui.profile.value });
  });
  ui.modifier.addEventListener('change', () => {
    if (state === null) return;
    const next = clone(state.config);
    const profile = viewedProfile(next);
    profile.modifier = ui.modifier.value === '' ? null : ui.modifier.value as StadiaButton;
    const error = submit(next);
    if (error !== null) {
      ui.status.prepend(create('p', 'bad', `Cannot change modifier: ${error}`));
      ui.modifier.value = viewedProfile(state.config).modifier ?? '';
    }
  });
  ui.addRule.addEventListener('click', () => {
    if (state === null) return;
    draft = {
      profile: viewedProfile(state.config).name,
      rule: { id: newRuleId(), name: 'New rule', enabled: true, trigger: { kind: 'combo', buttons: [] }, actions: [defaultAction('keys', state.config)] },
      isNew: true,
    };
    draftError = null;
    recording = true;
    recordedButtons = [];
    render();
  });
  ui.newProfile.addEventListener('click', () => {
    if (state === null) return;
    const input = textInput('', () => undefined, 'Profile name');
    const create_ = create('button', 'primary', 'Create');
    create_.type = 'button';
    const cancel = create('button', undefined, 'Cancel');
    cancel.type = 'button';
    const message = create('span', 'bad small');
    const close = () => ui.profileTools.replaceChildren();
    create_.addEventListener('click', () => {
      if (state === null) return;
      const next = clone(state.config);
      next.profiles.push({ name: input.value.trim(), modifier: 'stadia', rules: [] });
      next.activeProfile = input.value.trim();
      const error = submit(next);
      if (error === null) close();
      else message.textContent = error;
    });
    cancel.addEventListener('click', close);
    ui.profileTools.replaceChildren(input, create_, cancel, message);
    input.focus();
  });
  ui.deleteProfile.addEventListener('click', () => {
    if (state === null) return;
    const name = viewedProfile(state.config).name;
    const confirm = create('button', 'danger', `Delete “${name}”`);
    confirm.type = 'button';
    const cancel = create('button', undefined, 'Keep it');
    cancel.type = 'button';
    const message = create('span', 'bad small');
    confirm.addEventListener('click', () => {
      if (state === null) return;
      const next = clone(state.config);
      next.profiles = next.profiles.filter((profile) => profile.name !== name);
      if (next.activeProfile === name) next.activeProfile = next.profiles[0]?.name ?? '';
      const error = submit(next);
      if (error === null) ui.profileTools.replaceChildren();
      else message.textContent = error;
    });
    cancel.addEventListener('click', () => ui.profileTools.replaceChildren());
    ui.profileTools.replaceChildren(create('span', undefined, `Delete profile “${name}” and its ${viewedProfile(state.config).rules.length} rules?`), confirm, cancel, message);
  });
}
