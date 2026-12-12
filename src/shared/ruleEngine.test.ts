import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ActionConfig, Rule } from './actionConfig.ts';
import { RuleEngine } from './ruleEngine.ts';

function rule(id: string, trigger: Rule['trigger']): Rule {
  return { id, name: id, enabled: true, trigger, actions: [{ kind: 'media', command: 'playPause' }] };
}

function config(rules: Rule[], modifier: ActionConfig['profiles'][number]['modifier'] = 'stadia'): ActionConfig {
  return {
    version: 1,
    enabled: true,
    activeProfile: 'Desktop',
    profiles: [
      { name: 'Desktop', modifier, rules },
      { name: 'Gaming', modifier: 'stadia', rules: [rule('gaming-a', { kind: 'combo', buttons: ['a'] })] },
    ],
  };
}

function fired(engine: RuleEngine, pressed: string[], time: number): string[] {
  return engine.update(pressed, time).map((firing) => firing.rule.id);
}

describe('RuleEngine combos', () => {
  it('should fire once when the modifier and the combo are held together', () => {
    const engine = new RuleEngine(config([rule('play', { kind: 'combo', buttons: ['a'] })]));

    assert.deepEqual(fired(engine, ['stadia'], 0), []);
    assert.deepEqual(fired(engine, ['stadia', 'a'], 10), ['play']);
    assert.deepEqual(fired(engine, ['stadia', 'a'], 20), []);
  });

  it('should not fire without the modifier', () => {
    const engine = new RuleEngine(config([rule('play', { kind: 'combo', buttons: ['a'] })]));

    assert.deepEqual(fired(engine, ['a'], 0), []);
  });

  it('should need an exact match so Stadia + A + B does not also trigger Stadia + A + B + X', () => {
    const engine = new RuleEngine(config([rule('ab', { kind: 'combo', buttons: ['a', 'b'] }), rule('abx', { kind: 'combo', buttons: ['a', 'b', 'x'] })]));

    assert.deepEqual(fired(engine, ['stadia', 'a', 'b'], 0), ['ab']);
    assert.deepEqual(fired(engine, ['stadia', 'a', 'b', 'x'], 10), ['abx']);
  });

  it('should fire again after the combo is released and pressed again', () => {
    const engine = new RuleEngine(config([rule('play', { kind: 'combo', buttons: ['a'] })]));

    fired(engine, ['stadia', 'a'], 0);
    fired(engine, ['stadia'], 10);

    assert.deepEqual(fired(engine, ['stadia', 'a'], 20), ['play']);
  });

  it('should fire combos without a modifier when the profile has none', () => {
    const engine = new RuleEngine(config([rule('l1r1', { kind: 'combo', buttons: ['l1', 'r1'] })], null));

    assert.deepEqual(fired(engine, ['l1', 'r1'], 0), ['l1r1']);
  });

  it('should ignore disabled rules and a disabled configuration', () => {
    const disabledRule = { ...rule('play', { kind: 'combo', buttons: ['a'] }), enabled: false };
    const engine = new RuleEngine(config([disabledRule]));
    assert.deepEqual(fired(engine, ['stadia', 'a'], 0), []);

    const off = new RuleEngine({ ...config([rule('play', { kind: 'combo', buttons: ['a'] })]), enabled: false });
    assert.deepEqual(fired(off, ['stadia', 'a'], 0), []);
  });
});

describe('RuleEngine holds', () => {
  it('should fire once the button has been held long enough, checked by tick', () => {
    const engine = new RuleEngine(config([rule('hold', { kind: 'hold', button: 'capture', milliseconds: 1000 })]));

    fired(engine, ['stadia', 'capture'], 0);
    assert.deepEqual(engine.tick(900).map((firing) => firing.rule.id), []);
    assert.deepEqual(engine.tick(1000).map((firing) => firing.rule.id), ['hold']);
    assert.deepEqual(engine.tick(1500).map((firing) => firing.rule.id), []);
  });

  it('should not fire when released early', () => {
    const engine = new RuleEngine(config([rule('hold', { kind: 'hold', button: 'capture', milliseconds: 1000 })]));

    fired(engine, ['stadia', 'capture'], 0);
    fired(engine, ['stadia'], 500);

    assert.deepEqual(engine.tick(1200), []);
  });
});

describe('RuleEngine double taps', () => {
  it('should fire on the second tap inside the window', () => {
    const engine = new RuleEngine(config([rule('double', { kind: 'doubleTap', button: 'x', withinMilliseconds: 400 })]));

    fired(engine, ['stadia', 'x'], 0);
    fired(engine, ['stadia'], 80);

    assert.deepEqual(fired(engine, ['stadia', 'x'], 300), ['double']);
  });

  it('should not fire when the second tap is too late', () => {
    const engine = new RuleEngine(config([rule('double', { kind: 'doubleTap', button: 'x', withinMilliseconds: 400 })]));

    fired(engine, ['stadia', 'x'], 0);
    fired(engine, ['stadia'], 80);

    assert.deepEqual(fired(engine, ['stadia', 'x'], 600), []);
  });
});

describe('RuleEngine profiles', () => {
  it('should use the newly active profile and not re-fire buttons still held from the switch', () => {
    const engine = new RuleEngine(config([rule('play', { kind: 'combo', buttons: ['a'] })]));
    fired(engine, ['stadia', 'a'], 0);

    engine.setActiveProfile('Gaming');

    assert.deepEqual(fired(engine, ['stadia', 'a'], 10), []);
    fired(engine, ['stadia'], 20);
    assert.deepEqual(fired(engine, ['stadia', 'a'], 30), ['gaming-a']);
  });

  it('should reject switching to an unknown profile', () => {
    const engine = new RuleEngine(config([]));

    assert.throws(() => engine.setActiveProfile('Nope'), /No profile named "Nope"/);
  });
});
