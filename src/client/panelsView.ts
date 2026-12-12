// 🗂️ Collapsible panels. Defaults come from the page (a body marked `hidden` starts collapsed);
// each browser remembers its own choices in localStorage.
import { element } from './dom.ts';
import { PANEL_STORAGE_KEY, resolvePanelState } from './panelState.ts';

interface Panel {
  id: string;
  toggle: HTMLButtonElement;
  body: HTMLElement;
}

const panels: Panel[] = [...document.querySelectorAll<HTMLElement>('[data-panel]')].map((section) => {
  const id = section.dataset['panel'];
  if (id === undefined) {
    throw new Error('Panel section is missing data-panel');
  }
  return { id, toggle: element<HTMLButtonElement>('.panel-toggle', section), body: element<HTMLElement>('.panel-body', section) };
});

// 🚧 Browser storage can be switched off (private windows, blocked site data); then panels simply use their defaults.
function readSaved(): string | null {
  try {
    return window.localStorage.getItem(PANEL_STORAGE_KEY);
  } catch {
    return null;
  }
}

function save(state: Record<string, boolean>): void {
  try {
    window.localStorage.setItem(PANEL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable: the choice still applies until the page reloads.
  }
}

function apply(panel: Panel, expanded: boolean): void {
  panel.body.hidden = !expanded;
  panel.toggle.setAttribute('aria-expanded', String(expanded));
  panel.toggle.closest('section')?.classList.toggle('collapsed', !expanded);
}

export function initializePanels(): void {
  const defaults = Object.fromEntries(panels.map((panel) => [panel.id, !panel.body.hidden]));
  const state = resolvePanelState(readSaved(), defaults);
  for (const panel of panels) {
    apply(panel, state[panel.id] ?? true);
    panel.toggle.addEventListener('click', () => {
      state[panel.id] = !(state[panel.id] ?? true);
      apply(panel, state[panel.id] ?? true);
      save(state);
    });
  }
}
