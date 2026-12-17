import { loadOptions, onStorageChanged, saveOptions } from '../../lib/storage';
import type { UserOptions } from '../../lib/types';

const instantOpenCheckbox = document.getElementById('instantOpenCheckbox') as HTMLInputElement;
const createClipLinkCheckbox = document.getElementById('createClipLinkCheckbox') as HTMLInputElement;
const disableAutocompleteCheckbox = document.getElementById(
  'disableAutocompleteCheckbox',
) as HTMLInputElement;
const twitchClipOffsetInput = document.getElementById('twitchClipOffsetInput') as HTMLInputElement;
const kickClipOffsetInput = document.getElementById('kickClipOffsetInput') as HTMLInputElement;

let currentOptions: UserOptions;

function syncInputs(options: UserOptions): void {
  instantOpenCheckbox.checked = options.instantOpen;
  createClipLinkCheckbox.checked = options.createClipLink;
  disableAutocompleteCheckbox.checked = options.disableAutocomplete;
  if (document.activeElement !== twitchClipOffsetInput) {
    twitchClipOffsetInput.value = String(options.twitchClipOffset);
  }
  if (document.activeElement !== kickClipOffsetInput) {
    kickClipOffsetInput.value = String(options.kickClipOffset);
  }
}

function bindOffsetInput(
  input: HTMLInputElement,
  key: 'twitchClipOffset' | 'kickClipOffset',
): void {
  const parseValue = (): number | null => {
    const trimmed = input.value.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isFinite(parsed) ? parsed : null;
  };

  input.addEventListener('input', () => {
    const parsed = parseValue();
    if (parsed === null) return;
    currentOptions = { ...currentOptions, [key]: parsed };
    void saveOptions(currentOptions);
  });

  input.addEventListener('change', () => {
    const parsed = parseValue();
    if (parsed === null) {
      input.value = String(currentOptions[key]);
      return;
    }
    input.value = String(parsed);
    currentOptions = { ...currentOptions, [key]: parsed };
    void saveOptions(currentOptions);
  });
}

async function init(): Promise<void> {
  currentOptions = await loadOptions();
  syncInputs(currentOptions);

  onStorageChanged({
    onOptionsChange: (next) => {
      currentOptions = next;
      syncInputs(next);
    },
  });

  instantOpenCheckbox.addEventListener('change', () => {
    currentOptions = { ...currentOptions, instantOpen: instantOpenCheckbox.checked };
    void saveOptions(currentOptions);
  });

  createClipLinkCheckbox.addEventListener('change', () => {
    currentOptions = { ...currentOptions, createClipLink: createClipLinkCheckbox.checked };
    void saveOptions(currentOptions);
  });

  disableAutocompleteCheckbox.addEventListener('change', () => {
    currentOptions = {
      ...currentOptions,
      disableAutocomplete: disableAutocompleteCheckbox.checked,
    };
    void saveOptions(currentOptions);
  });

  bindOffsetInput(twitchClipOffsetInput, 'twitchClipOffset');
  bindOffsetInput(kickClipOffsetInput, 'kickClipOffset');
}

void init();
