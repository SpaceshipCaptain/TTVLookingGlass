import { browser } from 'wxt/browser';
import type { Site } from './types';
import { convertToOrdinal, formatSeconds } from './vodSync';

export type StatusColor = 'twitch' | 'kick' | 'error' | 'warn';

export type StatusSegment = string | { text: string; color: StatusColor };

export function renderStatusSegments(container: HTMLElement, segments: StatusSegment[]): void {
  container.textContent = '';
  for (const segment of segments) {
    if (typeof segment === 'string') {
      container.appendChild(document.createTextNode(segment));
    } else {
      const span = document.createElement('span');
      span.className = `lg-status-${segment.color}`;
      span.textContent = segment.text;
      container.appendChild(span);
    }
  }
}

export type InfoMessagePayload =
  | { code: 'default'; noVodData: boolean }
  | { code: 'targetTwitch' }
  | { code: 'targetKick' }
  | { code: 'foundVod'; name: string; nVods: number; placement: number; api: Site }
  | { code: 'noFoundVod'; name: string; nVods: number; placement: number }
  | { code: 'oldVods'; name: string; nVods: number }
  | { code: 'olderThanVods'; name: string; nVods: number }
  | { code: 'removedName'; name: string }
  | { code: 'removedTwitchNames' }
  | { code: 'removedKickNames' }
  | { code: 'removedAllNames' }
  | { code: 'clear' }
  | { code: 'noUser' }
  | { code: 'zeroVods'; name: string }
  | { code: 'noPlayerTime' }
  | { code: 'notInSuggestions'; name: string }
  | { code: 'twitchAPIFail' }
  | { code: 'kickAPIFail' }
  | { code: 'apiFail' }
  | { code: 'notVod' }
  | { code: 'embedFallback' };

export function buildStatusSegments(payload: InfoMessagePayload): StatusSegment[] {
  switch (payload.code) {
    case 'default':
      return [
        payload.noVodData
          ? 'No VOD data. Links generated may be inaccurate. Submit /options for more info.'
          : 'Enter name to search vods. Submit /options for settings and info.',
      ];
    case 'targetTwitch':
      return [
        'Searching\u00A0',
        { text: 'Twitch', color: 'twitch' },
        '. Use shift+tab to hotkey toggle.',
      ];
    case 'targetKick':
      return [
        'Searching\u00A0',
        { text: 'Kick', color: 'kick' },
        '. Use shift+tab to hotkey toggle.',
      ];
    case 'foundVod': {
      const place = convertToOrdinal(payload.placement);
      return [
        { text: payload.name, color: payload.api },
        `\u00A0Found in ${place} VOD of ${payload.nVods}. Right-click bubble for details.`,
      ];
    }
    case 'noFoundVod': {
      const vodBefore = convertToOrdinal(payload.placement);
      const vodAfter = convertToOrdinal(payload.placement + 1);
      return [
        { text: payload.name, color: 'error' },
        `\u00A0Not found. Searched ${payload.nVods} VODs and this occurred in between ${vodBefore} and ${vodAfter} VODs.`,
      ];
    }
    case 'oldVods':
      return [
        { text: payload.name, color: 'error' },
        `\u00A0All ${payload.nVods} VODs are older than this.`,
      ];
    case 'olderThanVods':
      return [
        { text: payload.name, color: 'error' },
        `\u00A0This is older than all ${payload.nVods} VODs.`,
      ];
    case 'removedName':
      return [{ text: payload.name, color: 'warn' }, '\u00A0removed from suggestions.'];
    case 'removedTwitchNames':
      return [{ text: 'Twitch suggestions have been cleared.', color: 'warn' }];
    case 'removedKickNames':
      return [{ text: 'Kick suggestions have been cleared.', color: 'warn' }];
    case 'removedAllNames':
      return [{ text: 'All suggestions have been cleared.', color: 'warn' }];
    case 'clear':
      return [{ text: 'Cleared all links.', color: 'warn' }];
    case 'noUser':
      return [{ text: 'User not found. Try again.', color: 'error' }];
    case 'zeroVods':
      return [{ text: payload.name, color: 'error' }, '\u00A0has 0 vods.'];
    case 'noPlayerTime':
      return [
        {
          text: "ERROR: Can't find player time. Contact Dev if error persists.",
          color: 'error',
        },
      ];
    case 'notInSuggestions':
      return [{ text: payload.name, color: 'error' }, '\u00A0was not in suggestions list.'];
    case 'twitchAPIFail':
      return [
        {
          text: 'ERROR: Twitch API did not return data. Contact Dev if this persists.',
          color: 'error',
        },
      ];
    case 'kickAPIFail':
      return [
        {
          text: 'ERROR: Kick API did not return data. Contact Dev if this persists.',
          color: 'error',
        },
      ];
    case 'apiFail':
      return [
        {
          text: 'ERROR: API did not return data. Contact Dev if this persists.',
          color: 'error',
        },
      ];
    case 'notVod':
      return [{ text: 'Not a VOD: LookingGlass disabled.', color: 'error' }];
    case 'embedFallback':
      return [
        {
          text: 'Failed to embed, using floating mode. Contact Dev if this persists.',
          color: 'warn',
        },
      ];
  }
}

export function flashError(inputBox: HTMLInputElement | null): void {
  if (!inputBox) return;
  inputBox.classList.add('lg-error');
  window.setTimeout(() => {
    inputBox.classList.remove('lg-error');
  }, 500);
}

export function createIconToggle(
  inputBox: HTMLInputElement,
  onToggle: () => void,
): HTMLDivElement {
  const iconContainer = document.createElement('div');
  iconContainer.className = 'lg-icon-container';

  const twitchIcon = document.createElement('img');
  twitchIcon.className = 'lg-api-icon lg-twitch-icon';
  twitchIcon.src = browser.runtime.getURL('/icons/twitch.svg');
  twitchIcon.alt = 'Twitch';
  twitchIcon.width = 22;
  twitchIcon.height = 22;
  iconContainer.appendChild(twitchIcon);

  const kickIcon = document.createElement('img');
  kickIcon.className = 'lg-api-icon lg-kick-icon';
  kickIcon.src = browser.runtime.getURL('/icons/kick.svg');
  kickIcon.alt = 'Kick';
  kickIcon.width = 22;
  kickIcon.height = 22;
  iconContainer.appendChild(kickIcon);

  const handleToggle = (event: MouseEvent) => {
    event.preventDefault();
    onToggle();
    inputBox.focus();
  };

  iconContainer.addEventListener('click', handleToggle);
  iconContainer.addEventListener('contextmenu', handleToggle);

  return iconContainer;
}

export interface LinkBubbleParams {
  link: string;
  displayName: string;
  urlTime: string;
  currentVodTime: number;
  site: Site;
  isVideoPage: boolean;
  onRefresh: (container: HTMLDivElement) => void;
  onRemove: () => void;
}

export function createLinkBubble(params: LinkBubbleParams): HTMLDivElement {
  const container = document.createElement('div');
  container.className = 'lg-bubble-container';

  const bubble = document.createElement('a');
  bubble.className = `lg-bubble lg-${params.site}`;
  bubble.href = params.link;
  bubble.target = '_blank';
  bubble.rel = 'noopener noreferrer';

  const playerTime = document.createElement('span');
  playerTime.className = 'lg-player-time';
  playerTime.textContent =
    params.currentVodTime > 0 ? `${formatSeconds(params.currentVodTime)}➔` : '➔';
  bubble.appendChild(playerTime);

  const targetName = document.createElement('span');
  targetName.className = 'lg-target-name';
  targetName.textContent = params.displayName;
  bubble.appendChild(targetName);

  const targetTime = document.createElement('span');
  targetTime.className = 'lg-target-time';
  targetTime.textContent = `@${params.urlTime}`;
  bubble.appendChild(targetTime);

  container.appendChild(bubble);

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'lg-close-link';
  close.textContent = '❌';
  close.addEventListener('click', (event) => {
    event.stopPropagation();
    container.remove();
    params.onRemove();
  });
  container.appendChild(close);

  if (params.isVideoPage) {
    bubble.title = 'Alt+click to refresh to the current time';
    bubble.addEventListener('click', (event) => {
      if (!event.altKey) return;
      event.preventDefault();
      params.onRefresh(container);
    });
  }

  container.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    container.classList.toggle('lg-active');
  });

  return container;
}
