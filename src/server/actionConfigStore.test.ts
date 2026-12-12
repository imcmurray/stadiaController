import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_ACTION_CONFIG } from '../shared/actionConfig.ts';
import { ActionConfigStore } from './actionConfigStore.ts';

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'action-config-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('ActionConfigStore', () => {
  it('should create the default configuration when none exists', async () => {
    const store = new ActionConfigStore(join(directory, 'nested', 'actions.json'));

    const loaded = await store.load();

    assert.deepEqual(loaded, { config: DEFAULT_ACTION_CONFIG, error: null });
    assert.deepEqual(JSON.parse(readFileSync(join(directory, 'nested', 'actions.json'), 'utf8')), DEFAULT_ACTION_CONFIG);
  });

  it('should load a valid saved configuration', async () => {
    const path = join(directory, 'actions.json');
    writeFileSync(path, JSON.stringify({ ...DEFAULT_ACTION_CONFIG, enabled: false }));

    const loaded = await new ActionConfigStore(path).load();

    assert.equal(loaded.config.enabled, false);
    assert.equal(loaded.error, null);
  });

  it('should keep an invalid file untouched, disable actions and explain why', async () => {
    const path = join(directory, 'actions.json');
    writeFileSync(path, '{"version":1,"enabled":true}');

    const loaded = await new ActionConfigStore(path).load();

    assert.equal(loaded.config.enabled, false);
    assert.match(loaded.error ?? '', /actions\.json: profiles: must be an array/);
    assert.equal(readFileSync(path, 'utf8'), '{"version":1,"enabled":true}');
  });

  it('should save atomically without leaving a temporary file behind', async () => {
    const path = join(directory, 'actions.json');
    const store = new ActionConfigStore(path);

    await store.save({ ...DEFAULT_ACTION_CONFIG, activeProfile: 'Gaming' });

    assert.equal(JSON.parse(readFileSync(path, 'utf8')).activeProfile, 'Gaming');
    assert.equal(existsSync(`${path}.tmp`), false);
  });
});
