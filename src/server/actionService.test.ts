import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Action, ActionConfig } from '../shared/actionConfig.ts';
import type { ActionFiringView, ActionsState, InputFrame } from '../shared/protocol.ts';
import { ActionConfigStore } from './actionConfigStore.ts';
import { ActionService, type ActionExecutor } from './actionService.ts';

class RecordingExecutor implements ActionExecutor {
  readonly performed: Action[] = [];
  readonly helperStatus = { available: true, error: null };
  failOn: Action['kind'] | null = null;

  async perform(action: Action): Promise<void> {
    if (action.kind === this.failOn) {
      throw new Error(`${action.kind} failed`);
    }
    this.performed.push(action);
  }
}

const config: ActionConfig = {
  version: 1,
  enabled: true,
  activeProfile: 'Desktop',
  profiles: [
    {
      name: 'Desktop',
      modifier: 'stadia',
      rules: [
        { id: 'play', name: 'Play', enabled: true, trigger: { kind: 'combo', buttons: ['a'] }, actions: [{ kind: 'media', command: 'playPause' }, { kind: 'rumble', strength: 0.3, milliseconds: 60 }] },
        { id: 'gaming', name: 'Gaming', enabled: true, trigger: { kind: 'combo', buttons: ['options'] }, actions: [{ kind: 'switchProfile', profile: 'Gaming' }] },
      ],
    },
    { name: 'Gaming', modifier: 'stadia', rules: [] },
  ],
};

function frame(pressed: string[], milliseconds: number): InputFrame {
  return { timestampMicroseconds: milliseconds * 1000, virtual: false, events: [], pressed, gesture: [], lastCombo: null, axes: [] };
}

let directory: string;
let executor: RecordingExecutor;
let firings: ActionFiringView[];
let states: ActionsState[];
let service: ActionService;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'action-service-'));
  const store = new ActionConfigStore(join(directory, 'actions.json'));
  await store.save(config);
  executor = new RecordingExecutor();
  firings = [];
  states = [];
  service = await ActionService.create(store, executor, {
    fired: (firing) => firings.push(firing),
    state: (state) => states.push(state),
  });
});

afterEach(() => {
  service.stop();
  rmSync(directory, { recursive: true, force: true });
});

describe('ActionService', () => {
  it('should run every action of a fired rule in order and report the results', async () => {
    await service.handleFrame(frame(['stadia', 'a'], 1000));

    assert.deepEqual(executor.performed, config.profiles[0]?.rules[0]?.actions);
    assert.deepEqual(firings.map((firing) => [firing.ruleName, firing.profile, firing.results.map((result) => result.ok)]), [['Play', 'Desktop', [true, true]]]);
  });

  it('should keep running later actions when one fails and report the failure', async () => {
    executor.failOn = 'media';

    await service.handleFrame(frame(['stadia', 'a'], 1000));

    assert.deepEqual(executor.performed.map((action) => action.kind), ['rumble']);
    assert.deepEqual(firings[0]?.results.map((result) => result.error), ['media failed', null]);
  });

  it('should switch and persist the active profile', async () => {
    await service.handleFrame(frame(['stadia', 'options'], 1000));

    assert.equal(states.at(-1)?.config.activeProfile, 'Gaming');
    assert.equal(JSON.parse(readFileSync(join(directory, 'actions.json'), 'utf8')).activeProfile, 'Gaming');
  });

  it('should validate and persist a configuration saved from the page', async () => {
    await service.save({ ...config, enabled: false });

    assert.equal(states.at(-1)?.config.enabled, false);
    await service.handleFrame(frame(['stadia', 'a'], 1000));
    assert.deepEqual(executor.performed, []);
  });

  it('should reject an invalid configuration from the page and keep the current one', async () => {
    await assert.rejects(service.save({ ...config, activeProfile: 'Nope' }), /activeProfile: no profile named "Nope"/);

    assert.equal(service.state.config.activeProfile, 'Desktop');
  });

  it('should run a rule on request for testing it from the page', async () => {
    await service.runRule('play');

    assert.deepEqual(executor.performed.map((action) => action.kind), ['media', 'rumble']);
    assert.equal(firings[0]?.manual, true);
  });

  it('should reject running a rule that does not exist', async () => {
    await assert.rejects(service.runRule('missing'), /No rule with id "missing"/);
  });
});
