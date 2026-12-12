import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePanelState } from './panelState.ts';

const defaults = { live: true, log: true, rumble: false, battery: false };

describe('resolvePanelState', () => {
  it('should use the defaults when nothing was saved', () => {
    assert.deepEqual(resolvePanelState(null, defaults), defaults);
  });

  it('should apply saved choices over the defaults', () => {
    assert.deepEqual(resolvePanelState('{"live":false,"rumble":true}', defaults), { live: false, log: true, rumble: true, battery: false });
  });

  it('should ignore saved panels that no longer exist', () => {
    assert.deepEqual(resolvePanelState('{"retired":true}', defaults), defaults);
  });

  it('should fall back to the defaults when the saved value is not a map of booleans', () => {
    assert.deepEqual(resolvePanelState('not json', defaults), defaults);
    assert.deepEqual(resolvePanelState('["live"]', defaults), defaults);
    assert.deepEqual(resolvePanelState('{"live":"yes"}', defaults), defaults);
  });
});
