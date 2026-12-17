import type { Site, SuggestionsMap } from './types';

export function getTopSuggestion(
  prefix: string,
  suggestions: SuggestionsMap,
  site: Site,
): string {
  const normalized = prefix.toLowerCase();
  if (!normalized) return '';

  const siteSuggestions = suggestions[site] ?? {};
  const matches = Object.entries(siteSuggestions)
    .filter(([name]) => name.startsWith(normalized))
    .sort((a, b) => b[1] - a[1]);

  return matches[0]?.[0] ?? '';
}

export interface AutocompleteConfig {
  isDisabled: () => boolean;
  getTargetSite: () => Site;
  getSuggestions: () => SuggestionsMap;
  onToggleTarget: () => void;
}

export function attachAutocomplete(
  input: HTMLInputElement,
  config: AutocompleteConfig,
): void {
  const applySuggestion = (inputType?: string) => {
    if (config.isDisabled()) return;
    if (!input.value) return;

    const position = input.selectionStart ?? input.value.length;
    const suggestion = getTopSuggestion(
      input.value,
      config.getSuggestions(),
      config.getTargetSite(),
    );

    if (suggestion && inputType !== 'deleteContentBackward') {
      const newValue =
        input.value.substring(0, position) + suggestion.substring(input.value.length);
      input.value = newValue;
      input.setSelectionRange(position, position + suggestion.length);
    }
  };

  input.addEventListener('input', (event) => {
    const inputEvent = event as InputEvent;
    applySuggestion(inputEvent.inputType);
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') {
      if (event.shiftKey) {
        event.preventDefault();
        config.onToggleTarget();
        const cursor = input.selectionStart ?? input.value.length;
        input.value = input.value.substring(0, cursor);
        applySuggestion();
      } else if (!config.isDisabled()) {
        event.preventDefault();
        input.setSelectionRange(input.value.length, input.value.length);
      }
      return;
    }

    if (event.key === 'Backspace' && event.ctrlKey && !config.isDisabled()) {
      input.value = '';
    }
  });
}
