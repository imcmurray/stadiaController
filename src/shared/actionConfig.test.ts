import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ACTION_CONFIG, describeAction, describeTrigger, parseActionConfig, type ActionConfig } from './actionConfig.ts';

function config(overrides: Partial<ActionConfig> = {}): ActionConfig {
  return {
    version: 1,
    enabled: true,
    activeProfile: 'Desktop',
    profiles: [{
      name: 'Desktop',
      modifier: 'stadia',
      rules: [{ id: 'play', name: 'Play / pause', enabled: true, trigger: { kind: 'combo', buttons: ['a'] }, actions: [{ kind: 'media', command: 'playPause' }] }],
    }],
    ...overrides,
  };
}

describe('parseActionConfig', () => {
  it('should accept a well-formed configuration unchanged', () => {
    assert.deepEqual(parseActionConfig(config()), config());
  });

  it('should accept the shipped default configuration', () => {
    assert.deepEqual(parseActionConfig(DEFAULT_ACTION_CONFIG), DEFAULT_ACTION_CONFIG);
  });

  it('should point at the exact field that is wrong', () => {
    const broken = config();
    (broken.profiles[0]?.rules[0]?.trigger as { buttons: string[] }).buttons = ['a', 'banana'];

    assert.throws(() => parseActionConfig(broken), /profiles\[0\]\.rules\[0\]\.trigger\.buttons\[1\]: "banana" is not a Stadia button/);
  });

  it('should reject unknown properties so typos are caught', () => {
    assert.throws(() => parseActionConfig({ ...config(), enabeld: true }), /config: unknown property "enabeld"/);
  });

  it('should reject an invalid keyboard shortcut', () => {
    const broken = config();
    broken.profiles[0]!.rules[0]!.actions = [{ kind: 'keys', shortcut: 'Ctrl+Banana' }];

    assert.throws(() => parseActionConfig(broken), /actions\[0\]\.shortcut: Unknown key "Banana"/);
  });

  it('should reject a combo that includes the profile modifier', () => {
    const broken = config();
    broken.profiles[0]!.rules[0]!.trigger = { kind: 'combo', buttons: ['stadia', 'a'] };

    assert.throws(() => parseActionConfig(broken), /trigger\.buttons: "stadia" is the profile modifier/);
  });

  it('should reject two rules with the same trigger in one profile', () => {
    const broken = config();
    const rule = broken.profiles[0]!.rules[0]!;
    broken.profiles[0]!.rules.push({ ...rule, id: 'again', name: 'Again' });

    assert.throws(() => parseActionConfig(broken), /rules\[1\]\.trigger: same trigger as rule "Play \/ pause"/);
  });

  it('should reject a switch to a profile that does not exist', () => {
    const broken = config();
    broken.profiles[0]!.rules[0]!.actions = [{ kind: 'switchProfile', profile: 'Nope' }];

    assert.throws(() => parseActionConfig(broken), /actions\[0\]\.profile: no profile named "Nope"/);
  });

  it('should reject an active profile that does not exist', () => {
    assert.throws(() => parseActionConfig(config({ activeProfile: 'Missing' })), /activeProfile: no profile named "Missing"/);
  });

  it('should reject out-of-range hold durations', () => {
    const broken = config();
    broken.profiles[0]!.rules[0]!.trigger = { kind: 'hold', button: 'a', milliseconds: 50 };

    assert.throws(() => parseActionConfig(broken), /trigger\.milliseconds: must be an integer between 200 and 10000/);
  });
});

describe('describeTrigger and describeAction', () => {
  it('should describe triggers with the modifier', () => {
    assert.equal(describeTrigger({ kind: 'combo', buttons: ['l1', 'a'] }, 'stadia'), 'Stadia + L1 + A');
    assert.equal(describeTrigger({ kind: 'hold', button: 'capture', milliseconds: 1500 }, 'stadia'), 'Stadia + hold Capture 1.5 s');
    assert.equal(describeTrigger({ kind: 'doubleTap', button: 'x', withinMilliseconds: 400 }, null), 'double-tap X');
  });

  it('should describe actions', () => {
    assert.equal(describeAction({ kind: 'keys', shortcut: 'Super+E' }), 'Press Super+E');
    assert.equal(describeAction({ kind: 'command', program: 'firefox', arguments: ['--new-window'] }), 'Run firefox --new-window');
    assert.equal(describeAction({ kind: 'rumble', strength: 0.3, milliseconds: 80 }), 'Rumble 30% for 80 ms');
  });
});
