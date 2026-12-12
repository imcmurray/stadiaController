import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DeviceReader } from './deviceReader.ts';

const POLL_MILLISECONDS = 5;
let directory: string;
let writer: FileHandle | null = null;
let reader: DeviceReader | null = null;

// 🧵 A FIFO stands in for a device node. Opening it read-write never blocks on Linux,
// and keeping that writer open stops the reader from seeing end-of-file.
async function openFifo(): Promise<string> {
  directory = mkdtempSync(join(tmpdir(), 'device-reader-'));
  const path = join(directory, 'device');
  execFileSync('mkfifo', [path]);
  writer = await open(path, 'r+');
  return path;
}

function waitFor<T>(predicate: () => T | undefined, timeoutMilliseconds: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      const value = predicate();
      if (value !== undefined) return resolve(value);
      if (Date.now() - started > timeoutMilliseconds) return reject(new Error('Timed out'));
      setTimeout(check, 2);
    };
    check();
  });
}

afterEach(async () => {
  await reader?.stop();
  await writer?.close();
  reader = null;
  writer = null;
  rmSync(directory, { recursive: true, force: true });
});

describe('DeviceReader', () => {
  it('should deliver each chunk written to the device', async () => {
    const path = await openFifo();
    const chunks: Buffer[] = [];
    reader = await DeviceReader.open(path, { chunkBytes: 64, pollMilliseconds: POLL_MILLISECONDS, onData: (chunk) => chunks.push(chunk), onEnd: () => {} });

    await writer?.write(Buffer.from([1, 2, 3]));
    const received = await waitFor(() => chunks[0], 500);

    assert.deepEqual([...received], [1, 2, 3]);
  });

  it('should stop promptly while no data is pending, without blocking the process', async () => {
    const path = await openFifo();
    reader = await DeviceReader.open(path, { chunkBytes: 64, pollMilliseconds: POLL_MILLISECONDS, onData: () => {}, onEnd: () => {} });

    const started = Date.now();
    await reader.stop();

    assert.ok(Date.now() - started < 100, 'stop should not wait on a blocked read');
  });

  it('should report the end of the stream once every writer has gone', async () => {
    const path = await openFifo();
    let ended: Error | null | undefined;
    reader = await DeviceReader.open(path, { chunkBytes: 64, pollMilliseconds: POLL_MILLISECONDS, onData: () => {}, onEnd: (error) => { ended = error; } });

    await writer?.close();
    writer = null;

    assert.equal(await waitFor(() => ended, 500), null);
  });

  it('should stop delivering data after stop', async () => {
    const path = await openFifo();
    const chunks: Buffer[] = [];
    reader = await DeviceReader.open(path, { chunkBytes: 64, pollMilliseconds: POLL_MILLISECONDS, onData: (chunk) => chunks.push(chunk), onEnd: () => {} });

    await reader.stop();
    await writer?.write(Buffer.from([9]));
    await new Promise((resolve) => setTimeout(resolve, POLL_MILLISECONDS * 4));

    assert.deepEqual(chunks, []);
  });
});
