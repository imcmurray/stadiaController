// 🗂️ Which panels are expanded: page defaults overlaid with what this browser saved last time.

export const PANEL_STORAGE_KEY = 'stadia-inspector.panels.v1';

function isBooleanMap(value: unknown): value is Record<string, boolean> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.values(value).every((entry) => typeof entry === 'boolean');
}

function parseStored(stored: string): unknown {
  try {
    return JSON.parse(stored);
  } catch {
    return null;
  }
}

// 🧹 Saved preferences are the browser's, not ours to trust: anything malformed means "start from the defaults".
export function resolvePanelState(stored: string | null, defaults: Readonly<Record<string, boolean>>): Record<string, boolean> {
  const saved = stored === null ? null : parseStored(stored);
  if (!isBooleanMap(saved)) {
    return { ...defaults };
  }
  return Object.fromEntries(Object.entries(defaults).map(([panel, expanded]) => [panel, saved[panel] ?? expanded]));
}
