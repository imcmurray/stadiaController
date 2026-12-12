// 📥 Reads a device node with O_NONBLOCK and polls on EAGAIN, so no libuv worker thread ever sits
// blocked inside the kernel. A blocked read would stop the process from exiting until the next report.
import { Buffer } from 'node:buffer';
import { constants } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';

export interface DeviceReaderOptions {
  chunkBytes: number;
  pollMilliseconds: number;
  onData(chunk: Buffer): void;
  onEnd(error: Error | null): void;
}

function isWouldBlock(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EAGAIN';
}

export class DeviceReader {
  readonly #handle: FileHandle;
  readonly #options: DeviceReaderOptions;
  #timer: NodeJS.Timeout | null = null;
  #inFlight: Promise<void> | null = null;
  #stopped = false;

  private constructor(handle: FileHandle, options: DeviceReaderOptions) {
    this.#handle = handle;
    this.#options = options;
  }

  static async open(path: string, options: DeviceReaderOptions): Promise<DeviceReader> {
    if (!Number.isInteger(options.chunkBytes) || options.chunkBytes <= 0) {
      throw new Error(`chunkBytes must be a positive integer, received ${options.chunkBytes}`);
    }
    const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    const reader = new DeviceReader(handle, options);
    reader.#schedule(0);
    return reader;
  }

  #schedule(delayMilliseconds: number): void {
    if (this.#stopped) {
      return;
    }
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#inFlight = this.#drain();
    }, delayMilliseconds);
  }

  async #drain(): Promise<void> {
    while (!this.#stopped) {
      const buffer = Buffer.alloc(this.#options.chunkBytes);
      let bytesRead: number;
      try {
        ({ bytesRead } = await this.#handle.read(buffer, 0, buffer.length, null));
      } catch (error) {
        if (isWouldBlock(error)) {
          this.#schedule(this.#options.pollMilliseconds);
          return;
        }
        this.#finish(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      if (bytesRead === 0) {
        this.#finish(null);
        return;
      }
      if (!this.#stopped) {
        this.#options.onData(buffer.subarray(0, bytesRead));
      }
    }
  }

  #finish(error: Error | null): void {
    if (this.#stopped) {
      return;
    }
    this.#stopped = true;
    this.#options.onEnd(error);
    void this.#handle.close();
  }

  async stop(): Promise<void> {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    const alreadyStopped = this.#stopped;
    this.#stopped = true;
    await this.#inFlight;
    if (!alreadyStopped) {
      await this.#handle.close();
    }
  }
}
