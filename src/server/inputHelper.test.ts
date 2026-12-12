import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { InputHelper } from './inputHelper.ts';

const FAKE_HELPER = join(import.meta.dirname, 'fixtures', 'fakeInputHelper.mjs');
let helper: InputHelper | null = null;

afterEach(async () => {
  await helper?.stop();
  helper = null;
});

describe('InputHelper', () => {
  it('should send a request and resolve with the helper result', async () => {
    helper = InputHelper.start(process.execPath, [FAKE_HELPER]);

    assert.deepEqual(await helper.request({ op: 'hello' }), { version: 1, name: 'fake' });
  });

  it('should reject with the helper error message', async () => {
    helper = InputHelper.start(process.execPath, [FAKE_HELPER]);

    await assert.rejects(helper.request({ op: 'keyboard.tap', codes: [] }), /needs at least one key code/);
  });

  it('should match concurrent responses to their requests', async () => {
    helper = InputHelper.start(process.execPath, [FAKE_HELPER]);

    const [first, second] = await Promise.all([
      helper.request({ op: 'keyboard.tap', codes: [125, 18] }),
      helper.request({ op: 'keyboard.tap', codes: [99] }),
    ]);

    assert.deepEqual([first, second], [{ tapped: 2 }, { tapped: 1 }]);
  });

  it('should reject pending and later requests once the helper exits', async () => {
    helper = InputHelper.start(process.execPath, [FAKE_HELPER]);

    await assert.rejects(helper.request({ op: 'exit' }), /Input helper exited/);
    await assert.rejects(helper.request({ op: 'hello' }), /Input helper exited/);
  });

  it('should time out when the helper never answers', async () => {
    helper = InputHelper.start(process.execPath, [FAKE_HELPER], 100);

    await assert.rejects(helper.request({ op: 'ignore' }), /did not answer "ignore" within 100 ms/);
  });

  it('should report a missing binary as an error rather than crashing', async () => {
    helper = InputHelper.start('/nonexistent/stadia-input-helper', []);

    await assert.rejects(helper.request({ op: 'hello' }), /ENOENT/);
  });
});
