// 🎬 Runs combo actions: feeds input frames to the rule engine, performs the fired rules' actions,
// switches profiles and keeps the configuration file in sync with the page.
import { describeAction, parseActionConfig, type Action, type ActionConfig, type Rule } from '../shared/actionConfig.ts';
import type { ActionFiringView, ActionResultView, ActionsState, HelperStatus, InputFrame } from '../shared/protocol.ts';
import { RuleEngine } from '../shared/ruleEngine.ts';
import type { ActionConfigStore } from './actionConfigStore.ts';

export interface ActionExecutor {
  readonly helperStatus: HelperStatus;
  perform(action: Exclude<Action, { kind: 'switchProfile' }>): Promise<void>;
}

export interface ActionServiceListener {
  fired(firing: ActionFiringView): void;
  state(state: ActionsState): void;
}

const HOLD_TICK_MILLISECONDS = 50;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class ActionService {
  readonly #store: ActionConfigStore;
  readonly #executor: ActionExecutor;
  readonly #listener: ActionServiceListener;
  readonly #engine: RuleEngine;
  readonly #timer: NodeJS.Timeout;
  #config: ActionConfig;
  #configError: string | null;

  private constructor(store: ActionConfigStore, executor: ActionExecutor, listener: ActionServiceListener, config: ActionConfig, configError: string | null) {
    this.#store = store;
    this.#executor = executor;
    this.#listener = listener;
    this.#config = config;
    this.#configError = configError;
    this.#engine = new RuleEngine(config);
    this.#timer = setInterval(() => {
      for (const firing of this.#engine.tick(Date.now())) {
        void this.#run(firing.profile, firing.rule, false);
      }
    }, HOLD_TICK_MILLISECONDS);
  }

  static async create(store: ActionConfigStore, executor: ActionExecutor, listener: ActionServiceListener): Promise<ActionService> {
    const loaded = await store.load();
    return new ActionService(store, executor, listener, loaded.config, loaded.error);
  }

  get state(): ActionsState {
    return { config: this.#config, configPath: this.#store.path, configError: this.#configError, helper: this.#executor.helperStatus };
  }

  publishState(): void {
    this.#listener.state(this.state);
  }

  async handleFrame(frame: InputFrame): Promise<void> {
    for (const firing of this.#engine.update(frame.pressed, frame.timestampMicroseconds / 1000)) {
      await this.#run(firing.profile, firing.rule, false);
    }
  }

  async save(value: unknown): Promise<void> {
    const config = parseActionConfig(value);
    await this.#store.save(config);
    this.#config = config;
    this.#configError = null;
    this.#engine.setConfig(config);
    this.publishState();
  }

  async runRule(ruleId: string): Promise<void> {
    for (const profile of this.#config.profiles) {
      const rule = profile.rules.find((candidate) => candidate.id === ruleId);
      if (rule !== undefined) {
        await this.#run(profile.name, rule, true);
        return;
      }
    }
    throw new Error(`No rule with id "${ruleId}"`);
  }

  async #switchProfile(name: string): Promise<void> {
    this.#engine.setActiveProfile(name);
    this.#config = { ...this.#config, activeProfile: name };
    await this.#store.save(this.#config);
    this.publishState();
  }

  async #perform(action: Action): Promise<void> {
    if (action.kind === 'switchProfile') {
      await this.#switchProfile(action.profile);
    } else {
      await this.#executor.perform(action);
    }
  }

  // 🚧 Each action is its own boundary: one failure (no media player, missing program) is reported
  // with the firing and does not stop the rule's remaining actions.
  async #run(profile: string, rule: Rule, manual: boolean): Promise<void> {
    const results: ActionResultView[] = [];
    for (const action of rule.actions) {
      try {
        await this.#perform(action);
        results.push({ action: describeAction(action), ok: true, error: null });
      } catch (error) {
        results.push({ action: describeAction(action), ok: false, error: errorMessage(error) });
      }
    }
    this.#listener.fired({ ruleId: rule.id, ruleName: rule.name, profile, manual, timeMilliseconds: Date.now(), results });
  }

  stop(): void {
    clearInterval(this.#timer);
  }
}
