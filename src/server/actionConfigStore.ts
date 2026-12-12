// 💾 Loads and saves the combo-action configuration file.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DEFAULT_ACTION_CONFIG, parseActionConfig, type ActionConfig } from '../shared/actionConfig.ts';

export function defaultActionConfigPath(): string {
  const configHome = process.env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config');
  return join(configHome, 'stadia-controller', 'actions.json');
}

export interface LoadedActionConfig {
  config: ActionConfig;
  error: string | null;
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export class ActionConfigStore {
  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  // 🚧 A hand-edited file with a mistake must not crash the server or be overwritten:
  // actions are disabled and the error is shown until the user saves a valid configuration.
  async load(): Promise<LoadedActionConfig> {
    let text: string;
    try {
      text = await readFile(this.path, 'utf8');
    } catch (error) {
      if (!isMissingFile(error)) {
        throw error;
      }
      await this.save(DEFAULT_ACTION_CONFIG);
      return { config: DEFAULT_ACTION_CONFIG, error: null };
    }
    try {
      return { config: parseActionConfig(JSON.parse(text)), error: null };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { config: { ...DEFAULT_ACTION_CONFIG, enabled: false }, error: `${this.path}: ${message}` };
    }
  }

  async save(config: ActionConfig): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.tmp`;
    await writeFile(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, this.path);
  }
}
