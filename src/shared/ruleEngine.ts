// ⚙️ Decides which rules fire from the stream of held-button sets.
// Combos fire the moment the held set (minus the profile modifier) exactly matches; holds fire from
// tick() once held long enough; double-taps fire on the second press inside the window.
import type { ActionConfig, Profile, Rule } from './actionConfig.ts';

export interface RuleFiring {
  profile: string;
  rule: Rule;
}

function sameSet(first: ReadonlySet<string>, second: readonly string[]): boolean {
  return first.size === second.length && second.every((entry) => first.has(entry));
}

export class RuleEngine {
  #config: ActionConfig;
  #activeProfile: string;
  #held = new Set<string>();
  #pressedAt = new Map<string, number>();
  #firedWhileHeld = new Set<string>();
  #lastTapAt = new Map<string, number>();
  #suppressUntilReleased = false;

  constructor(config: ActionConfig) {
    this.#config = config;
    this.#activeProfile = config.activeProfile;
  }

  get activeProfile(): string {
    return this.#activeProfile;
  }

  setConfig(config: ActionConfig): void {
    this.#config = config;
    this.#activeProfile = config.activeProfile;
    this.#resetForProfileChange();
  }

  setActiveProfile(name: string): void {
    if (!this.#config.profiles.some((profile) => profile.name === name)) {
      throw new Error(`No profile named "${name}"`);
    }
    this.#activeProfile = name;
    this.#resetForProfileChange();
  }

  #resetForProfileChange(): void {
    this.#firedWhileHeld.clear();
    this.#lastTapAt.clear();
    this.#suppressUntilReleased = this.#held.size > 0;
  }

  #profile(): Profile {
    const profile = this.#config.profiles.find((candidate) => candidate.name === this.#activeProfile);
    if (profile === undefined) {
      throw new Error(`Active profile "${this.#activeProfile}" is missing from the configuration`);
    }
    return profile;
  }

  #withoutModifier(profile: Profile): Set<string> | null {
    if (profile.modifier !== null && !this.#held.has(profile.modifier)) {
      return null;
    }
    return new Set([...this.#held].filter((button) => button !== profile.modifier));
  }

  update(pressed: readonly string[], timeMilliseconds: number): RuleFiring[] {
    const previous = this.#held;
    this.#held = new Set(pressed);
    const newlyPressed = pressed.filter((button) => !previous.has(button));
    for (const button of newlyPressed) {
      this.#pressedAt.set(button, timeMilliseconds);
    }
    for (const button of previous) {
      if (!this.#held.has(button)) this.#pressedAt.delete(button);
    }

    const profile = this.#profile();
    const others = this.#withoutModifier(profile);
    if (this.#suppressUntilReleased) {
      if (others === null || others.size === 0) this.#suppressUntilReleased = false;
      return [];
    }
    if (!this.#config.enabled || others === null) {
      this.#firedWhileHeld.clear();
      return [];
    }

    const firings: RuleFiring[] = [];
    for (const rule of profile.rules) {
      if (!rule.enabled) continue;
      const trigger = rule.trigger;
      if (trigger.kind === 'combo') {
        const matches = sameSet(others, trigger.buttons);
        if (matches && !this.#firedWhileHeld.has(rule.id)) {
          this.#firedWhileHeld.add(rule.id);
          firings.push({ profile: profile.name, rule });
        } else if (!matches) {
          this.#firedWhileHeld.delete(rule.id);
        }
      } else if (trigger.kind === 'hold') {
        if (!sameSet(others, [trigger.button])) this.#firedWhileHeld.delete(rule.id);
      } else if (newlyPressed.includes(trigger.button) && sameSet(others, [trigger.button])) {
        const lastTap = this.#lastTapAt.get(rule.id);
        if (lastTap !== undefined && timeMilliseconds - lastTap <= trigger.withinMilliseconds) {
          this.#lastTapAt.delete(rule.id);
          firings.push({ profile: profile.name, rule });
        } else {
          this.#lastTapAt.set(rule.id, timeMilliseconds);
        }
      }
    }
    return firings;
  }

  tick(timeMilliseconds: number): RuleFiring[] {
    const profile = this.#profile();
    const others = this.#withoutModifier(profile);
    if (!this.#config.enabled || others === null || this.#suppressUntilReleased) {
      return [];
    }
    const firings: RuleFiring[] = [];
    for (const rule of profile.rules) {
      const trigger = rule.trigger;
      if (!rule.enabled || trigger.kind !== 'hold' || this.#firedWhileHeld.has(rule.id) || !sameSet(others, [trigger.button])) {
        continue;
      }
      const pressedAt = this.#pressedAt.get(trigger.button);
      if (pressedAt !== undefined && timeMilliseconds - pressedAt >= trigger.milliseconds) {
        this.#firedWhileHeld.add(rule.id);
        firings.push({ profile: profile.name, rule });
      }
    }
    return firings;
  }
}
