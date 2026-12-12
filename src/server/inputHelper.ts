// 🦀 Runs the Rust input helper and exchanges JSON-lines requests/responses with it.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';

export type HelperRequest =
  | { op: 'hello' }
  | { op: 'keyboard.open' }
  | { op: 'keyboard.tap'; codes: number[] }
  | { op: string; [key: string]: unknown };

interface Pending {
  operation: string;
  resolve(result: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

const DEFAULT_TIMEOUT_MILLISECONDS = 3000;

function isResponse(value: unknown): value is { id: number | null; ok: boolean; result?: unknown; error?: string } {
  return typeof value === 'object' && value !== null && 'id' in value && 'ok' in value;
}

export class InputHelper {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #timeoutMilliseconds: number;
  readonly #pending = new Map<number, Pending>();
  #nextId = 1;
  #failure: Error | null = null;
  #exited: Promise<void>;

  private constructor(child: ChildProcessWithoutNullStreams, timeoutMilliseconds: number) {
    this.#child = child;
    this.#timeoutMilliseconds = timeoutMilliseconds;
    this.#exited = new Promise((resolve) => {
      child.once('close', (code, signal) => {
        this.#fail(new Error(`Input helper exited (${signal ?? `code ${code}`})`));
        resolve();
      });
    });
    child.once('error', (error) => this.#fail(error));
    createInterface({ input: child.stdout }).on('line', (line) => this.#receive(line));
    createInterface({ input: child.stderr }).on('line', (line) => console.log(`[helper] ${line}`));
  }

  static start(command: string, args: readonly string[], timeoutMilliseconds = DEFAULT_TIMEOUT_MILLISECONDS): InputHelper {
    return new InputHelper(spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] }), timeoutMilliseconds);
  }

  get failure(): Error | null {
    return this.#failure;
  }

  request(request: HelperRequest): Promise<unknown> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const id = this.#nextId;
    this.#nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`Input helper did not answer "${request.op}" within ${this.#timeoutMilliseconds} ms`));
      }, this.#timeoutMilliseconds);
      this.#pending.set(id, { operation: request.op, resolve, reject, timer });
      this.#child.stdin.write(`${JSON.stringify({ id, ...request })}\n`);
    });
  }

  #receive(line: string): void {
    const response: unknown = JSON.parse(line);
    if (!isResponse(response)) {
      throw new Error(`Input helper sent an unexpected line: ${line}`);
    }
    if (response.id === null) {
      console.log(`[helper] ${response.error ?? line}`);
      return;
    }
    const pending = this.#pending.get(response.id);
    if (pending === undefined) {
      return;
    }
    this.#pending.delete(response.id);
    clearTimeout(pending.timer);
    if (response.ok) {
      pending.resolve(response.result);
    } else {
      pending.reject(new Error(response.error ?? `Input helper failed "${pending.operation}"`));
    }
  }

  #fail(error: Error): void {
    this.#failure ??= error;
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(this.#failure);
    }
    this.#pending.clear();
  }

  async stop(): Promise<void> {
    if (this.#child.exitCode === null && this.#child.signalCode === null && this.#failure === null) {
      this.#child.stdin.end();
    }
    if (this.#child.pid !== undefined) {
      await this.#exited;
    }
  }
}
