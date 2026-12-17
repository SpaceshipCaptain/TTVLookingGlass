import { browser } from 'wxt/browser';
import type { SuggestionsMap, UserOptions } from './types';

export const MIN_DOCK_WIDTH = 420;

export const DEFAULT_OPTIONS: UserOptions = {
  instantOpen: false,
  createClipLink: false,
  disableAutocomplete: false,
  twitchClipOffset: -10,
  kickClipOffset: 0,
};

function normalizeOptions(stored?: Partial<UserOptions>): UserOptions {
  return {
    ...DEFAULT_OPTIONS,
    ...stored,
    twitchClipOffset:
      typeof stored?.twitchClipOffset === 'number' && Number.isFinite(stored.twitchClipOffset)
        ? Math.trunc(stored.twitchClipOffset)
        : DEFAULT_OPTIONS.twitchClipOffset,
    kickClipOffset:
      typeof stored?.kickClipOffset === 'number' && Number.isFinite(stored.kickClipOffset)
        ? Math.trunc(stored.kickClipOffset)
        : DEFAULT_OPTIONS.kickClipOffset,
  };
}

export function createEmptySuggestions(): SuggestionsMap {
  return {
    twitch: {},
    kick: {},
  };
}

export async function loadOptions(): Promise<UserOptions> {
  const data = await browser.storage.local.get('options');
  const stored = data.options as Partial<UserOptions> | undefined;
  return normalizeOptions(stored);
}

export async function saveOptions(options: UserOptions): Promise<void> {
  await browser.storage.local.set({ options });
}

export async function loadSuggestions(): Promise<SuggestionsMap> {
  const data = await browser.storage.local.get(['suggestions', 'names']);

  if (data.suggestions) {
    const stored = data.suggestions as Partial<SuggestionsMap>;
    return {
      twitch: stored.twitch ?? {},
      kick: stored.kick ?? {},
    };
  }

  // Migrate legacy "names" storage format to per-site suggestions
  if (data.names) {
    const migrated: SuggestionsMap = {
      twitch: data.names as Record<string, number>,
      kick: {},
    };
    await browser.storage.local.set({ suggestions: migrated });
    await browser.storage.local.remove('names');
    return migrated;
  }

  return createEmptySuggestions();
}

export async function saveSuggestions(suggestions: SuggestionsMap): Promise<void> {
  await browser.storage.local.set({ suggestions });
}

function normalizeDockWidth(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(MIN_DOCK_WIDTH, Math.round(value));
}

export async function loadDockWidth(): Promise<number | null> {
  const data = await browser.storage.local.get('dockWidth');
  return normalizeDockWidth(data.dockWidth);
}

export async function saveDockWidth(width: number | null): Promise<void> {
  if (width === null) {
    await browser.storage.local.remove('dockWidth');
    return;
  }
  await browser.storage.local.set({ dockWidth: Math.max(MIN_DOCK_WIDTH, Math.round(width)) });
}

export function onStorageChanged(callbacks: {
  onOptionsChange?: (options: UserOptions) => void;
  onSuggestionsChange?: (suggestions: SuggestionsMap) => void;
  onDockWidthChange?: (width: number | null) => void;
}): () => void {
  const listener = (
    changes: Record<string, { newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== 'local') return;

    if (changes.options?.newValue && callbacks.onOptionsChange) {
      callbacks.onOptionsChange(normalizeOptions(changes.options.newValue as Partial<UserOptions>));
    }

    if (changes.suggestions?.newValue && callbacks.onSuggestionsChange) {
      const next = changes.suggestions.newValue as Partial<SuggestionsMap>;
      callbacks.onSuggestionsChange({
        twitch: next.twitch ?? {},
        kick: next.kick ?? {},
      });
    }

    if ('dockWidth' in changes && callbacks.onDockWidthChange) {
      callbacks.onDockWidthChange(normalizeDockWidth(changes.dockWidth.newValue));
    }
  };

  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
