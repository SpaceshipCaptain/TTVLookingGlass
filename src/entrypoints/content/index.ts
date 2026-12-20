import { defineContentScript } from 'wxt/utils/define-content-script';
import { attachAutocomplete } from '../../lib/autocomplete';
import {
  ClientApiError,
  fetchClipInfo,
  fetchUserVideos,
  fetchVideoInfo,
  openOptionsPage,
} from '../../lib/messaging';
import {
  detectSite,
  getDefaultDockLeft,
  getDockAnchorElement,
  getExpressTarget,
  getKickVideoUsername,
  getPlayerEmbedAnchor,
  getPlayerSeconds,
  getUrlSlug,
  isClipPage,
  isSupportedMediaPage,
  isVideoPage,
  type PlayerEmbedTarget,
} from '../../lib/sites';
import {
  createEmptySuggestions,
  DEFAULT_OPTIONS,
  loadDockWidth,
  loadOptions,
  loadSuggestions,
  MIN_DOCK_WIDTH,
  onStorageChanged,
  saveDockWidth,
  saveSuggestions,
} from '../../lib/storage';
import type { Site, SuggestionsMap, UserOptions } from '../../lib/types';
import {
  buildStatusSegments,
  createIconToggle,
  createLinkBubble,
  flashError,
  renderStatusSegments,
  type InfoMessagePayload,
} from '../../lib/ui';
import { dateToSeconds, findMatchingVod } from '../../lib/vodSync';
import './style.css';

interface GuiRefs {
  expressWrapper: HTMLDivElement | null;
  expressInputBox: HTMLInputElement | null;
  mainWrapper: HTMLDivElement | null;
  topDiv: HTMLDivElement | null;
  inputBox: HTMLInputElement | null;
  infoDiv: HTMLDivElement | null;
  botDiv: HTMLDivElement | null;
  collapseBtn: HTMLButtonElement | null;
  collapseArrow: HTMLSpanElement | null;
}

interface AppState {
  site: Site;
  targetAPI: Site;
  suggestions: SuggestionsMap;
  options: UserOptions;
  noVodData: boolean;
  url: string | null;
  timeStamp: number | null;
  collapsed: boolean;
  dockWidth: number | null;
}

function attachDragBehavior(
  wrapper: HTMLDivElement,
  handle: HTMLElement,
  callbacks: { onManualMove: () => void; onResetPosition: () => void },
): void {
  let startX = 0;
  let startY = 0;
  let initialLeft = 0;
  let initialTop = 0;

  const onPointerMove = (event: PointerEvent) => {
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    const maxLeft = Math.max(0, window.innerWidth - wrapper.offsetWidth);
    const maxTop = Math.max(0, window.innerHeight - wrapper.offsetHeight);
    const nextLeft = Math.min(maxLeft, Math.max(0, initialLeft + dx));
    const nextTop = Math.min(maxTop, Math.max(0, initialTop + dy));

    wrapper.style.left = `${nextLeft}px`;
    wrapper.style.top = `${nextTop}px`;
    wrapper.style.bottom = 'auto';
    callbacks.onManualMove();
  };

  const onPointerUp = (event: PointerEvent) => {
    wrapper.classList.remove('lg-dragging');
    if (handle.hasPointerCapture(event.pointerId)) {
      handle.releasePointerCapture(event.pointerId);
    }
    handle.removeEventListener('pointermove', onPointerMove);
    handle.removeEventListener('pointerup', onPointerUp);
    handle.removeEventListener('pointercancel', onPointerUp);
  };

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const rect = wrapper.getBoundingClientRect();
    startX = event.clientX;
    startY = event.clientY;
    initialLeft = rect.left;
    initialTop = rect.top;

    wrapper.classList.add('lg-dragging');
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener('pointermove', onPointerMove);
    handle.addEventListener('pointerup', onPointerUp);
    handle.addEventListener('pointercancel', onPointerUp);
  });

  // Double-click grip to snap back to default sidebar-aligned position
  handle.addEventListener('dblclick', () => {
    wrapper.style.left = '';
    wrapper.style.top = '';
    wrapper.style.bottom = '';
    callbacks.onResetPosition();
  });
}

function attachResizeBehavior(
  wrapper: HTMLDivElement,
  handle: HTMLElement,
  onCommitWidth: (width: number | null) => void,
): void {
  let startX = 0;
  let initialWidth = 0;
  let maxWidth = 0;
  let nextWidth: number | null = null;

  const onPointerMove = (event: PointerEvent) => {
    const dx = event.clientX - startX;
    const rawWidth = initialWidth + dx;
    const clamped = Math.round(Math.min(maxWidth, Math.max(MIN_DOCK_WIDTH, rawWidth)));
    nextWidth = clamped;
    wrapper.style.setProperty('--lg-dock-width', `${clamped}px`);
  };

  const onPointerUp = (event: PointerEvent) => {
    wrapper.classList.remove('lg-resizing');
    if (handle.hasPointerCapture(event.pointerId)) {
      handle.releasePointerCapture(event.pointerId);
    }
    handle.removeEventListener('pointermove', onPointerMove);
    handle.removeEventListener('pointerup', onPointerUp);
    handle.removeEventListener('pointercancel', onPointerUp);
    if (nextWidth !== null) {
      onCommitWidth(nextWidth);
      nextWidth = null;
    }
  };

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const rect = wrapper.getBoundingClientRect();
    startX = event.clientX;
    initialWidth = rect.width;
    maxWidth = Math.max(MIN_DOCK_WIDTH, window.innerWidth - rect.left - 16);
    nextWidth = null;

    wrapper.classList.add('lg-resizing');
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener('pointermove', onPointerMove);
    handle.addEventListener('pointerup', onPointerUp);
    handle.addEventListener('pointercancel', onPointerUp);
  });

  // Double-click right edge to reset width to default
  handle.addEventListener('dblclick', () => {
    wrapper.style.removeProperty('--lg-dock-width');
    onCommitWidth(null);
  });
}

export default defineContentScript({
  matches: ['*://*.twitch.tv/*', '*://*.kick.com/*'],
  runAt: 'document_end',
  async main(ctx) {
    const site = detectSite(window.location.hostname);
    if (!site) return;

    console.log('TTVLookingGlass Extension Initiated. Created by SpaceshipCaptain');

    const gui: GuiRefs = {
      expressWrapper: null,
      expressInputBox: null,
      mainWrapper: null,
      topDiv: null,
      inputBox: null,
      infoDiv: null,
      botDiv: null,
      collapseBtn: null,
      collapseArrow: null,
    };

    const state: AppState = {
      site,
      targetAPI: site,
      suggestions: createEmptySuggestions(),
      options: { ...DEFAULT_OPTIONS },
      noVodData: false,
      url: null,
      timeStamp: null,
      collapsed: false,
      dockWidth: null,
    };

    // Incremented on every SPA navigation to discard stale in-flight API responses
    let navId = 0;

    // Load options, suggestions, & dock width before injecting UI to avoid startup race conditions
    const [initialOptions, initialSuggestions, initialDockWidth] = await Promise.all([
      loadOptions(),
      loadSuggestions(),
      loadDockWidth(),
    ]);
    if (ctx.isInvalid) return;

    state.options = initialOptions;
    state.suggestions = initialSuggestions;
    state.dockWidth = initialDockWidth;

    function applyDockWidth(width: number | null): void {
      state.dockWidth = width;
      if (!gui.mainWrapper || mountMode !== 'floating') return;
      if (width === null) {
        gui.mainWrapper.style.removeProperty('--lg-dock-width');
      } else {
        gui.mainWrapper.style.setProperty('--lg-dock-width', `${width}px`);
      }
    }

    const unsubscribeStorage = onStorageChanged({
      onOptionsChange: (next) => {
        state.options = next;
      },
      onSuggestionsChange: (next) => {
        state.suggestions = next;
      },
      onDockWidthChange: (next) => {
        applyDockWidth(next);
      },
    });
    ctx.onInvalidated(unsubscribeStorage);

    type MountMode = 'embedded' | 'floating';
    const EMBED_FALLBACK_DELAY_MS = 4500;
    const EMBED_RETRY_INTERVAL_MS = 250;
    const EMBED_FAILURE_COOLDOWN_MS = 5000;
    let mountMode: MountMode | null = null;
    let embeddedTarget: PlayerEmbedTarget | null = null;
    let forceFloating = false;
    let failedEmbedAnchors = new WeakMap<Element, number>();
    let embedGraceDeadline: number | null = null;
    let embedRetryTimeout: number | undefined;
    let infoResetTimeout: number | undefined;
    let infoFadeTimeout: number | undefined;
    let hideWrapperTimeout: number | undefined;
    let manuallyPositioned = false;
    let dockAnchorObserver: ResizeObserver | null = null;
    let observedAnchor: Element | null = null;
    let embedAnchorObserver: ResizeObserver | null = null;
    let botScrollObserver: ResizeObserver | null = null;

    function isEmbedAnchorCoolingDown(el: Element): boolean {
      const until = failedEmbedAnchors.get(el);
      if (until === undefined) return false;
      if (Date.now() >= until) {
        failedEmbedAnchors.delete(el);
        return false;
      }
      return true;
    }

    function markEmbedAnchorFailed(el: Element): void {
      failedEmbedAnchors.set(el, Date.now() + EMBED_FAILURE_COOLDOWN_MS);
    }

    function syncCurrentEmbeddedAlignment(): void {
      if (!gui.mainWrapper || mountMode !== 'embedded' || !embeddedTarget) return;
      syncEmbeddedAlignment(gui.mainWrapper, embeddedTarget);
    }

    function stopEmbedAnchorObserver(): void {
      window.removeEventListener('resize', syncCurrentEmbeddedAlignment);
      embedAnchorObserver?.disconnect();
      embedAnchorObserver = null;
    }

    function startEmbedAnchorObserver(target: PlayerEmbedTarget): void {
      stopEmbedAnchorObserver();
      if (target.position !== 'afterend') return;
      embedAnchorObserver = new ResizeObserver(() => {
        syncCurrentEmbeddedAlignment();
      });
      embedAnchorObserver.observe(target.element);
      if (target.element.parentElement) {
        embedAnchorObserver.observe(target.element.parentElement);
      }
      window.addEventListener('resize', syncCurrentEmbeddedAlignment);
    }

    function shouldLimitBotHeight(): boolean {
      return mountMode === 'floating' || (state.site === 'twitch' && isClipPage(state.site));
    }

    function syncBotScrollable(): void {
      const bot = gui.botDiv;
      if (!bot) return;
      const isOverflowing = shouldLimitBotHeight() && bot.scrollHeight > bot.clientHeight + 1;
      bot.classList.toggle('lg-scrollable', isOverflowing);
    }

    function clearEmbedRetry(): void {
      window.clearTimeout(embedRetryTimeout);
      embedRetryTimeout = undefined;
      embedGraceDeadline = null;
    }

    function scheduleEmbedRetry(): void {
      if (embedRetryTimeout !== undefined) return;
      embedRetryTimeout = ctx.setTimeout(() => {
        embedRetryTimeout = undefined;
        guiCheck();
      }, EMBED_RETRY_INTERVAL_MS);
    }

    function syncEmbeddedAlignment(wrapper: HTMLDivElement, target: PlayerEmbedTarget): void {
      if (target.position === 'afterbegin') {
        wrapper.style.marginLeft = '12px';
        wrapper.style.marginRight = '12px';
        wrapper.style.maxWidth = '';
        return;
      }

      const parent = target.element.parentElement;
      if (!parent) return;

      const anchorRect = target.element.getBoundingClientRect();
      const parentRect = parent.getBoundingClientRect();
      const parentStyle = window.getComputedStyle(parent);
      const padLeft = Number.parseFloat(parentStyle.paddingLeft) || 0;
      const padRight = Number.parseFloat(parentStyle.paddingRight) || 0;

      const contentLeft = parentRect.left + padLeft;
      const contentRight = parentRect.right - padRight;
      const leftInset = Math.max(0, Math.round(anchorRect.left - contentLeft));
      const rightInset = Math.max(0, Math.round(contentRight - anchorRect.right));

      wrapper.style.marginLeft = leftInset > 0 ? `${leftInset}px` : '';
      wrapper.style.marginRight = rightInset > 0 ? `${rightInset}px` : '';
      wrapper.style.maxWidth = anchorRect.width > 0 ? `${Math.round(anchorRect.width)}px` : '';
    }

    function syncDefaultDockPosition(): void {
      if (!gui.mainWrapper || mountMode !== 'floating' || manuallyPositioned) return;
      const left = getDefaultDockLeft(state.site);
      gui.mainWrapper.style.setProperty('--lg-dock-left', `${left}px`);
    }

    function ensureDockAnchorObserved(): void {
      const anchor = getDockAnchorElement(state.site);
      if (!anchor || anchor === observedAnchor) return;
      dockAnchorObserver?.disconnect();
      dockAnchorObserver = new ResizeObserver(() => {
        syncDefaultDockPosition();
      });
      dockAnchorObserver.observe(anchor);
      observedAnchor = anchor;
    }

    function showInfo(payload: InfoMessagePayload): void {
      const info = gui.infoDiv;
      if (!info) return;

      window.clearTimeout(infoResetTimeout);
      window.clearTimeout(infoFadeTimeout);
      window.clearTimeout(hideWrapperTimeout);

      info.classList.toggle('lg-info-warning', state.noVodData);

      if (payload.code === 'noUser') {
        flashError(gui.inputBox);
      }

      if (payload.code === 'notVod') {
        if (gui.inputBox) gui.inputBox.style.display = 'none';
        if (gui.botDiv) {
          gui.botDiv.textContent = '';
        }
        const currentNavId = navId;
        hideWrapperTimeout = ctx.setTimeout(() => {
          if (currentNavId === navId) {
            gui.mainWrapper?.classList.add('lg-hidden');
          }
        }, 4500);
      }

      const segments = buildStatusSegments(payload);
      info.style.opacity = '0';

      infoFadeTimeout = ctx.setTimeout(() => {
        renderStatusSegments(info, segments);
        info.style.opacity = '1';

        if (payload.code !== 'default') {
          infoResetTimeout = ctx.setTimeout(() => {
            showInfo({ code: 'default', noVodData: state.noVodData });
          }, 6000);
        }
      }, 200);
    }

    function setApiState(nextSite: Site, suppressInfo = false): void {
      state.targetAPI = nextSite;
      const isTwitch = nextSite === 'twitch';

      if (gui.mainWrapper && gui.inputBox) {
        gui.mainWrapper.classList.toggle('lg-twitch', isTwitch);
        gui.mainWrapper.classList.toggle('lg-kick', !isTwitch);
        gui.inputBox.placeholder = isTwitch ? 'Search Twitch' : 'Search Kick';
        if (!suppressInfo) {
          showInfo({ code: isTwitch ? 'targetTwitch' : 'targetKick' });
        }
      }

      const expressWrapper = document.getElementById('lg-express-wrapper');
      if (expressWrapper) {
        expressWrapper.classList.toggle('lg-twitch', isTwitch);
        expressWrapper.classList.toggle('lg-kick', !isTwitch);
      }
    }

    function toggleApiTarget(): void {
      setApiState(state.targetAPI === 'twitch' ? 'kick' : 'twitch');
    }

    function setCollapsed(collapsed: boolean): void {
      state.collapsed = collapsed;
      if (gui.mainWrapper) {
        gui.mainWrapper.classList.toggle('lg-collapsed', collapsed);
        // Keep manually dragged dock inside viewport when expanding
        if (!collapsed && mountMode === 'floating' && gui.mainWrapper.style.left) {
          const rect = gui.mainWrapper.getBoundingClientRect();
          const maxLeft = Math.max(0, window.innerWidth - rect.width);
          const maxTop = Math.max(0, window.innerHeight - rect.height);
          gui.mainWrapper.style.left = `${Math.min(maxLeft, Math.max(0, rect.left))}px`;
          gui.mainWrapper.style.top = `${Math.min(maxTop, Math.max(0, rect.top))}px`;
        }
      }
      if (gui.collapseArrow) {
        gui.collapseArrow.textContent = collapsed ? '▴' : '▾';
      }
      if (gui.collapseBtn) {
        gui.collapseBtn.title = collapsed ? 'Expand LookingGlass' : 'Minimize LookingGlass';
      }
    }

    async function saveName(name: string, targetSite: Site): Promise<void> {
      if (state.options.disableAutocomplete) return;

      const lowerCaseName = name.toLowerCase();
      state.suggestions[targetSite][lowerCaseName] =
        (state.suggestions[targetSite][lowerCaseName] ?? 0) + 1;

      await saveSuggestions(state.suggestions);
    }

    async function removeName(name: string): Promise<void> {
      const lowercaseName = name.toLowerCase();
      const targetSite = state.targetAPI;

      if (state.suggestions[targetSite]?.[lowercaseName]) {
        delete state.suggestions[targetSite][lowercaseName];
        await saveSuggestions(state.suggestions);
        if (gui.mainWrapper) {
          showInfo({ code: 'removedName', name });
        }
      } else if (gui.mainWrapper) {
        showInfo({ code: 'notInSuggestions', name });
      }
    }

    async function clearAllNames(targetSite: Site | null = null): Promise<void> {
      if (targetSite) {
        state.suggestions[targetSite] = {};
      } else {
        state.suggestions = createEmptySuggestions();
      }

      await saveSuggestions(state.suggestions);

      if (!targetSite) {
        showInfo({ code: 'removedAllNames' });
      } else if (targetSite === 'twitch') {
        showInfo({ code: 'removedTwitchNames' });
      } else {
        showInfo({ code: 'removedKickNames' });
      }
    }

    function clearBubbles(): void {
      if (!gui.mainWrapper || !gui.botDiv) return;
      gui.botDiv.textContent = '';
      syncBotScrollable();
      showInfo({ code: 'clear' });
    }

    function spawnTestBubbles(count = 50): void {
      if (!import.meta.env.DEV || !gui.botDiv) return;
      const clamped = Math.min(200, Math.max(1, count));
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < clamped; i++) {
        const bubble = createLinkBubble({
          link: 'https://www.twitch.tv/spaceshipcaptain',
          displayName: 'SpaceshipCaptain',
          urlTime: '0h12m34s',
          currentVodTime: 0,
          site: 'twitch',
          isVideoPage: false,
          onRefresh: () => {},
          onRemove: () => {
            syncBotScrollable();
            showInfo({ code: 'default', noVodData: state.noVodData });
          },
        });
        fragment.appendChild(bubble);
      }
      gui.botDiv.appendChild(fragment);
      syncBotScrollable();
    }

    function handleCommand(command: string, inputBox: HTMLInputElement): void {
      const cmd = command.substring(1).trim().toLowerCase();
      if (cmd === 'options' || cmd === 'settings') {
        openOptionsPage();
      } else if (cmd === 'clear' && gui.mainWrapper) {
        clearBubbles();
      } else if (import.meta.env.DEV && (cmd === 'test' || cmd.startsWith('test ')) && gui.mainWrapper) {
        const arg = Number.parseInt(cmd.slice(4).trim(), 10);
        spawnTestBubbles(Number.isFinite(arg) ? arg : 50);
      } else if (cmd === 'float' && gui.mainWrapper) {
        forceFloating = !forceFloating;
        if (forceFloating) {
          clearEmbedRetry();
          applyMountMode('floating');
        } else {
          guiCheck();
        }
      } else if (cmd === 'clearallnames') {
        void clearAllNames();
      } else if (cmd === 'cleartwitch') {
        void clearAllNames('twitch');
      } else if (cmd === 'clearkick') {
        void clearAllNames('kick');
      } else {
        flashError(inputBox);
      }
    }

    function processInput(inputBox: HTMLInputElement): string | null {
      const raw = inputBox.value.trim();
      inputBox.value = '';

      if (raw.startsWith('/')) {
        handleCommand(raw, inputBox);
        return null;
      }

      if (raw.startsWith('-')) {
        void removeName(raw.substring(1));
        return null;
      }

      // Allow alphanumeric, underscore, and hyphen (Kick channel slugs can contain hyphens)
      const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '');
      if (!cleaned) {
        flashError(inputBox);
        return null;
      }

      return cleaned;
    }

    async function runExpressSearch(username: string): Promise<void> {
      try {
        const targetSite = state.targetAPI;
        const data = await fetchUserVideos(targetSite, username, 1);

        if (data.login) {
          await saveName(data.login, targetSite);
        }

        if (data.videos.length > 0) {
          window.open(data.videos[0].link, '_blank', 'noopener,noreferrer');
        } else {
          flashError(gui.expressInputBox);
        }
      } catch {
        flashError(gui.expressInputBox);
      }
    }

    async function searchUserVods(
      username: string,
      automated: boolean,
      options: { site?: Site; replace?: HTMLDivElement | null; openImmediately?: boolean } = {},
    ): Promise<void> {
      const targetSite = options.site ?? state.targetAPI;
      const replaceTarget = options.replace ?? null;
      const openImmediately = options.openImmediately ?? false;
      const requestNavId = navId;

      try {
        const apiData = await fetchUserVideos(targetSite, username, 100);
        if (requestNavId !== navId || ctx.isInvalid) return;

        if (!automated) {
          await saveName(apiData.login, targetSite);
        }

        if (state.timeStamp === null) {
          showInfo({ code: 'apiFail' });
          return;
        }

        let currentVodTime = 0;
        if (isVideoPage(state.site)) {
          const seconds = getPlayerSeconds(state.site);
          if (seconds === null) {
            showInfo({ code: 'noPlayerTime' });
            return;
          }
          currentVodTime = seconds;
        }

        const clipOffset = isClipPage(state.site)
          ? state.site === 'twitch'
            ? state.options.twitchClipOffset
            : state.options.kickClipOffset
          : 0;
        const targetTimestamp = state.timeStamp + currentVodTime + clipOffset;
        const result = findMatchingVod(apiData.videos, targetTimestamp, targetSite);

        switch (result.status) {
          case 'empty':
            showInfo({ code: 'zeroVods', name: apiData.displayName });
            return;
          case 'all_older':
            showInfo({ code: 'oldVods', name: apiData.displayName, nVods: result.count });
            return;
          case 'older_than_all':
            showInfo({ code: 'olderThanVods', name: apiData.displayName, nVods: result.count });
            return;
          case 'between':
            showInfo({
              code: 'noFoundVod',
              name: apiData.displayName,
              nVods: result.count,
              placement: result.placement,
            });
            return;
          case 'found': {
            if (openImmediately || (state.options.instantOpen && !automated)) {
              window.open(result.link, '_blank', 'noopener,noreferrer');
            }

            if (gui.botDiv) {
              const bubble = createLinkBubble({
                link: result.link,
                displayName: apiData.displayName,
                urlTime: result.formattedTime,
                currentVodTime,
                site: targetSite,
                isVideoPage: isVideoPage(state.site),
                onRefresh: (container) => {
                  void searchUserVods(apiData.login, true, {
                    site: targetSite,
                    replace: container,
                  });
                },
                onRemove: () => {
                  syncBotScrollable();
                  showInfo({ code: 'default', noVodData: state.noVodData });
                },
              });

              if (replaceTarget) {
                replaceTarget.replaceWith(bubble);
              } else {
                gui.botDiv.appendChild(bubble);
              }
              syncBotScrollable();
            }

            showInfo({
              code: 'foundVod',
              name: apiData.displayName,
              nVods: result.count,
              placement: result.placement,
              api: targetSite,
            });
          }
        }
      } catch (error) {
        if (requestNavId !== navId || ctx.isInvalid) return;
        if (error instanceof ClientApiError && error.type === 'not_found') {
          showInfo({ code: 'noUser' });
        } else {
          showInfo({ code: 'apiFail' });
        }
      }
    }

    async function loadCurrentMediaData(requestNavId: number): Promise<void> {
      try {
        if (isClipPage(state.site)) {
          const clip = await fetchClipInfo(state.site, getUrlSlug());
          if (requestNavId !== navId || ctx.isInvalid) return;

          if (clip.vod && (state.site === 'kick' || clip.vodOffsetSeconds !== null)) {
            state.timeStamp = dateToSeconds(clip.vod.createdAt) + (clip.vodOffsetSeconds ?? 0);
          } else {
            state.noVodData = true;
            showInfo({ code: 'default', noVodData: true });
            state.timeStamp = dateToSeconds(clip.createdAt) - 30;
          }

          if (state.options.createClipLink) {
            ctx.setTimeout(() => {
              if (requestNavId !== navId) return;
              void searchUserVods(clip.login, true, { site: state.site });
            }, 600);
          }
          return;
        }

        if (isVideoPage(state.site)) {
          const username = state.site === 'kick' ? getKickVideoUsername() : undefined;
          const video = await fetchVideoInfo(state.site, getUrlSlug(), username);
          if (requestNavId !== navId || ctx.isInvalid) return;

          if (state.site === 'twitch' && video.broadcastType !== 'ARCHIVE') {
            showInfo({ code: 'notVod' });
            return;
          }

          state.timeStamp = dateToSeconds(video.createdAt);
        }
      } catch (error) {
        if (requestNavId !== navId || ctx.isInvalid) return;
        console.error('Error loading current media data:', error);
        showInfo({ code: state.site === 'twitch' ? 'twitchAPIFail' : 'kickAPIFail' });
      }
    }

    function setupExpressBar(target: Element): void {
      const wrapper = document.createElement('div');
      wrapper.id = 'lg-express-wrapper';
      target.prepend(wrapper);

      const input = document.createElement('input');
      input.id = 'lg-express-input';
      input.className = 'lg-input-box';
      input.placeholder = 'Express Vod';
      input.spellcheck = false;
      input.autocomplete = 'off';

      const iconContainer = createIconToggle(input, toggleApiTarget);
      wrapper.appendChild(iconContainer);
      wrapper.appendChild(input);

      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          const name = processInput(input);
          if (name) {
            void runExpressSearch(name);
          }
        }
      });

      attachAutocomplete(input, {
        isDisabled: () => state.options.disableAutocomplete,
        getTargetSite: () => state.targetAPI,
        getSuggestions: () => state.suggestions,
        onToggleTarget: toggleApiTarget,
      });

      gui.expressWrapper = wrapper;
      gui.expressInputBox = input;
    }

    function isEmbeddedLayoutHealthy(wrapper: HTMLDivElement): boolean {
      if (wrapper.classList.contains('lg-hidden')) return true;

      const rect = wrapper.getBoundingClientRect();
      if (rect.width < 300 || rect.height < 24) return false;

      const wrapperStyle = window.getComputedStyle(wrapper);
      if (wrapperStyle.visibility === 'hidden' || Number.parseFloat(wrapperStyle.opacity) === 0) {
        return false;
      }

      let ancestor: HTMLElement | null = wrapper.parentElement;
      while (ancestor && ancestor !== document.body && ancestor !== document.documentElement) {
        const style = window.getComputedStyle(ancestor);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          Number.parseFloat(style.opacity) === 0
        ) {
          return false;
        }

        const clipsY = style.overflowY === 'hidden' || style.overflowY === 'clip';
        const clipsX = style.overflowX === 'hidden' || style.overflowX === 'clip';
        if (clipsY || clipsX) {
          const aRect = ancestor.getBoundingClientRect();
          if ((clipsY && aRect.height < 24) || (clipsX && aRect.width < 300)) {
            return false;
          }
        }

        ancestor = ancestor.parentElement;
      }

      return true;
    }

    function isAlreadyMountedAtTarget(
      wrapper: HTMLDivElement,
      target: PlayerEmbedTarget,
    ): boolean {
      if (
        mountMode !== 'embedded' ||
        !embeddedTarget ||
        embeddedTarget.element !== target.element ||
        embeddedTarget.position !== target.position
      ) {
        return false;
      }
      return target.position === 'afterend'
        ? target.element.nextElementSibling === wrapper
        : target.element.firstElementChild === wrapper;
    }

    function applyMountMode(
      mode: MountMode,
      target: PlayerEmbedTarget | null = null,
      options: { deferFloatingOnUnhealthy?: boolean } = {},
    ): boolean {
      const wrapper = gui.mainWrapper;
      if (!wrapper) return false;

      const hadInputFocus = document.activeElement === gui.inputBox;

      if (mode === 'embedded' && target && !isEmbedAnchorCoolingDown(target.element)) {
        if (isAlreadyMountedAtTarget(wrapper, target)) {
          syncEmbeddedAlignment(wrapper, target);
          if (!isEmbeddedLayoutHealthy(wrapper)) {
            markEmbedAnchorFailed(target.element);
            applyMountMode('floating');
          }
          return true;
        }

        window.removeEventListener('resize', syncDefaultDockPosition);
        dockAnchorObserver?.disconnect();
        dockAnchorObserver = null;
        observedAnchor = null;
        manuallyPositioned = false;

        wrapper.classList.remove('lg-floating');
        wrapper.classList.add('lg-embedded');
        wrapper.style.left = '';
        wrapper.style.top = '';
        wrapper.style.bottom = '';
        wrapper.style.removeProperty('--lg-dock-left');
        wrapper.style.removeProperty('--lg-dock-width');

        target.element.insertAdjacentElement(target.position, wrapper);
        syncEmbeddedAlignment(wrapper, target);
        mountMode = 'embedded';
        embeddedTarget = target;
        startEmbedAnchorObserver(target);
        syncBotScrollable();

        if (!isEmbeddedLayoutHealthy(wrapper)) {
          if (options.deferFloatingOnUnhealthy) {
            return false;
          }
          markEmbedAnchorFailed(target.element);
          applyMountMode('floating');
          return true;
        }

        if (hadInputFocus) {
          gui.inputBox?.focus();
        }
        return true;
      }

      stopEmbedAnchorObserver();

      if (mountMode === 'floating' && wrapper.parentElement === document.body) {
        ensureDockAnchorObserved();
        syncDefaultDockPosition();
        return true;
      }

      wrapper.classList.remove('lg-embedded');
      wrapper.classList.add('lg-floating');
      wrapper.style.marginLeft = '';
      wrapper.style.marginRight = '';
      wrapper.style.maxWidth = '';

      if (wrapper.parentElement !== document.body) {
        document.body.appendChild(wrapper);
      }

      const previousMode = mountMode;
      mountMode = 'floating';
      embeddedTarget = null;
      manuallyPositioned = false;
      applyDockWidth(state.dockWidth);
      syncDefaultDockPosition();
      ensureDockAnchorObserved();
      window.addEventListener('resize', syncDefaultDockPosition);
      setCollapsed(state.collapsed);
      syncBotScrollable();

      if (previousMode === 'embedded' && !forceFloating) {
        showInfo({ code: 'embedFallback' });
      }

      if (hadInputFocus) {
        gui.inputBox?.focus();
      }
      return true;
    }

    function mountGui(
      target: PlayerEmbedTarget | null,
      options: { deferFloatingOnUnhealthy?: boolean } = {},
    ): boolean {
      const mainWrapper = document.createElement('div');
      mainWrapper.id = 'lg-main-wrapper';
      mainWrapper.classList.add(`lg-site-${state.site}`);
      mainWrapper.classList.toggle('lg-twitch-clip', state.site === 'twitch' && isClipPage(state.site));

      // Left column: full-height grab handle (visible in floating fallback mode)
      const dragHandle = document.createElement('span');
      dragHandle.className = 'lg-drag-handle';
      dragHandle.textContent = '⠿';
      dragHandle.title = 'Drag to move (double-click to reset)';
      mainWrapper.appendChild(dragHandle);
      attachDragBehavior(mainWrapper, dragHandle, {
        onManualMove: () => {
          manuallyPositioned = true;
        },
        onResetPosition: () => {
          manuallyPositioned = false;
          syncDefaultDockPosition();
        },
      });

      // Center column: input + status on top, bubbles below
      const centerCol = document.createElement('div');
      centerCol.id = 'lg-center-col';
      mainWrapper.appendChild(centerCol);

      const topDiv = document.createElement('div');
      topDiv.id = 'lg-top-div';
      centerCol.appendChild(topDiv);

      const input = document.createElement('input');
      input.id = 'lg-main-input';
      input.className = 'lg-input-box';
      input.autocomplete = 'off';
      input.spellcheck = false;

      const iconContainer = createIconToggle(input, toggleApiTarget);
      topDiv.appendChild(iconContainer);
      topDiv.appendChild(input);

      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          const name = processInput(input);
          if (name) {
            void searchUserVods(name, false, { openImmediately: event.ctrlKey });
          }
        }
      });

      attachAutocomplete(input, {
        isDisabled: () => state.options.disableAutocomplete,
        getTargetSite: () => state.targetAPI,
        getSuggestions: () => state.suggestions,
        onToggleTarget: toggleApiTarget,
      });

      const infoDiv = document.createElement('div');
      infoDiv.id = 'lg-info-div';
      topDiv.appendChild(infoDiv);

      const botDiv = document.createElement('div');
      botDiv.id = 'lg-bot-div';
      botDiv.addEventListener('contextmenu', (event) => {
        event.preventDefault();
      });
      botDiv.addEventListener(
        'wheel',
        (event) => {
          if (shouldLimitBotHeight() && botDiv.scrollHeight > botDiv.clientHeight + 1) {
            event.stopPropagation();
          }
        },
        { passive: true },
      );
      botScrollObserver?.disconnect();
      botScrollObserver = new ResizeObserver(() => {
        syncBotScrollable();
      });
      botScrollObserver.observe(botDiv);
      centerCol.appendChild(botDiv);

      // Right column: minimize / maximize button (visible in floating fallback mode)
      const collapseBtn = document.createElement('button');
      collapseBtn.type = 'button';
      collapseBtn.className = 'lg-collapse-btn';

      const collapseArrow = document.createElement('span');
      collapseArrow.className = 'lg-collapse-arrow';
      collapseBtn.appendChild(collapseArrow);

      collapseBtn.addEventListener('click', () => {
        setCollapsed(!state.collapsed);
      });
      mainWrapper.appendChild(collapseBtn);

      // Right-edge horizontal resize handle (visible in floating fallback mode)
      const resizeHandle = document.createElement('div');
      resizeHandle.className = 'lg-resize-handle';
      resizeHandle.title = 'Drag to resize width (double-click to reset)';
      mainWrapper.appendChild(resizeHandle);
      attachResizeBehavior(mainWrapper, resizeHandle, (width) => {
        state.dockWidth = width;
        void saveDockWidth(width);
      });

      gui.mainWrapper = mainWrapper;
      gui.topDiv = topDiv;
      gui.inputBox = input;
      gui.infoDiv = infoDiv;
      gui.botDiv = botDiv;
      gui.collapseBtn = collapseBtn;
      gui.collapseArrow = collapseArrow;

      if (target && !isEmbedAnchorCoolingDown(target.element)) {
        const mounted = applyMountMode('embedded', target, options);
        if (!mounted) {
          const savedGraceDeadline = embedGraceDeadline;
          const wasForceFloating = forceFloating;
          unmountGui();
          embedGraceDeadline = savedGraceDeadline;
          forceFloating = wasForceFloating;
          return false;
        }
        return true;
      }

      applyMountMode('floating');
      return true;
    }

    function unmountGui(): void {
      navId++;
      clearEmbedRetry();
      window.clearTimeout(infoResetTimeout);
      window.clearTimeout(infoFadeTimeout);
      window.clearTimeout(hideWrapperTimeout);
      window.removeEventListener('resize', syncDefaultDockPosition);
      dockAnchorObserver?.disconnect();
      dockAnchorObserver = null;
      observedAnchor = null;
      stopEmbedAnchorObserver();
      botScrollObserver?.disconnect();
      botScrollObserver = null;
      manuallyPositioned = false;
      mountMode = null;
      embeddedTarget = null;
      forceFloating = false;
      failedEmbedAnchors = new WeakMap<Element, number>();
      gui.mainWrapper?.remove();
      gui.mainWrapper = null;
      gui.topDiv = null;
      gui.inputBox = null;
      gui.infoDiv = null;
      gui.botDiv = null;
      gui.collapseBtn = null;
      gui.collapseArrow = null;
      state.url = null;
      state.noVodData = false;
      state.timeStamp = null;
    }

    function resetGuiForNavigation(newPath: string): void {
      const currentNavId = ++navId;
      window.clearTimeout(hideWrapperTimeout);
      state.url = newPath;
      state.noVodData = false;
      state.timeStamp = null;

      if (gui.mainWrapper) {
        gui.mainWrapper.classList.remove('lg-hidden');
        gui.mainWrapper.classList.toggle(
          'lg-twitch-clip',
          state.site === 'twitch' && isClipPage(state.site),
        );
      }
      if (gui.inputBox) {
        gui.inputBox.style.display = '';
      }
      if (gui.botDiv) {
        gui.botDiv.textContent = '';
        syncBotScrollable();
      }

      setApiState(state.site, true);
      showInfo(
        mountMode === 'floating' && !forceFloating
          ? { code: 'embedFallback' }
          : { code: 'default', noVodData: false },
      );
      void loadCurrentMediaData(currentNavId);
    }

    function expressCheck(): void {
      if (document.getElementById('lg-express-input')) return;
      const target = getExpressTarget(state.site);
      if (target) {
        setupExpressBar(target);
        setApiState(state.targetAPI, true);
      }
    }

    function guiCheck(): void {
      const currentPath = window.location.pathname;
      const onMediaPage = isSupportedMediaPage(state.site);

      if (!onMediaPage) {
        clearEmbedRetry();
        if (gui.mainWrapper) {
          unmountGui();
        }
        return;
      }

      if (document.fullscreenElement) {
        clearEmbedRetry();
        if (gui.mainWrapper && state.url !== currentPath) {
          resetGuiForNavigation(currentPath);
        }
        return;
      }

      const embedTarget = forceFloating ? null : getPlayerEmbedAnchor();
      const usableTarget =
        embedTarget && !isEmbedAnchorCoolingDown(embedTarget.element) ? embedTarget : null;

      if (!gui.mainWrapper || !document.body.contains(gui.mainWrapper)) {
        if (gui.mainWrapper) {
          const savedGraceDeadline = embedGraceDeadline;
          const wasForceFloating = forceFloating;
          unmountGui();
          embedGraceDeadline = savedGraceDeadline;
          forceFloating = wasForceFloating;
        }

        if (embedGraceDeadline === null) {
          embedGraceDeadline = Date.now() + EMBED_FALLBACK_DELAY_MS;
        }
        const withinGracePeriod = Date.now() < embedGraceDeadline;

        if (usableTarget) {
          const mounted = mountGui(usableTarget, { deferFloatingOnUnhealthy: withinGracePeriod });
          if (mounted) {
            clearEmbedRetry();
            resetGuiForNavigation(currentPath);
            return;
          }
          scheduleEmbedRetry();
          return;
        }

        // Wait briefly for the player to finish rendering before falling back to floating
        if (withinGracePeriod) {
          scheduleEmbedRetry();
          return;
        }

        clearEmbedRetry();
        mountGui(null);
        resetGuiForNavigation(currentPath);
        return;
      }

      if (usableTarget) {
        clearEmbedRetry();
        applyMountMode('embedded', usableTarget);
      } else if (mountMode === 'embedded') {
        if (embedGraceDeadline === null) {
          embedGraceDeadline = Date.now() + EMBED_FALLBACK_DELAY_MS;
        }
        if (Date.now() < embedGraceDeadline) {
          scheduleEmbedRetry();
        } else {
          clearEmbedRetry();
          applyMountMode('floating');
        }
      } else {
        applyMountMode('floating');
      }

      // Smooth in-place update when scrolling between clips or navigating between VODs
      if (state.url !== currentPath) {
        failedEmbedAnchors = new WeakMap<Element, number>();
        resetGuiForNavigation(currentPath);
      }
    }

    function runChecks(): void {
      try {
        expressCheck();
      } catch (e) {
        console.error('expressCheck failed:', e);
      }
      try {
        guiCheck();
      } catch (e) {
        console.error('guiCheck failed:', e);
      }
    }

    // React immediately on SPA route changes (including scrollable clip feeds) and fullscreen toggles
    ctx.addEventListener(window, 'wxt:locationchange', () => {
      runChecks();
    });
    ctx.addEventListener(document, 'fullscreenchange', () => {
      runChecks();
    });

    function looper(): void {
      ctx.setTimeout(looper, 1500);
      runChecks();
    }

    ctx.onInvalidated(() => {
      unmountGui();
      gui.expressWrapper?.remove();
    });

    looper();
  },
});
