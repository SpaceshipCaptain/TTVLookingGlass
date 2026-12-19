import type { Site } from './types';

export function detectSite(hostname: string): Site | null {
  if (hostname.includes('twitch.tv')) return 'twitch';
  if (hostname.includes('kick.com')) return 'kick';
  return null;
}

const TWITCH_CLIP_PATH_RE = /^\/[^/]+\/clip\/[^/]+\/?$/;
const TWITCH_VIDEO_PATH_RE = /^\/videos\/[^/]+\/?$/;
const KICK_CLIP_PATH_RE = /^\/[^/]+\/clips\/[^/]+\/?$/;
const KICK_VIDEO_PATH_RE = /^\/[^/]+\/videos\/[^/]+\/?$/;

export function isClipPage(site: Site, loc: Location = window.location): boolean {
  if (site === 'twitch') {
    return TWITCH_CLIP_PATH_RE.test(loc.pathname);
  }
  return KICK_CLIP_PATH_RE.test(loc.pathname);
}

export function isVideoPage(site: Site, loc: Location = window.location): boolean {
  if (site === 'twitch') {
    return TWITCH_VIDEO_PATH_RE.test(loc.pathname);
  }
  return KICK_VIDEO_PATH_RE.test(loc.pathname);
}

export function isSupportedMediaPage(site: Site, loc: Location = window.location): boolean {
  return isVideoPage(site, loc) || isClipPage(site, loc);
}

export function getUrlSlug(pathname: string = window.location.pathname): string {
  const cleanPath = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  return cleanPath.substring(cleanPath.lastIndexOf('/') + 1);
}

export function getKickVideoUsername(pathname: string = window.location.pathname): string {
  return pathname.split('/')[1] ?? '';
}

export function getExpressTarget(site: Site): Element | null {
  if (site === 'twitch') {
    const prime = document.querySelector('div.top-nav__prime');
    return prime?.parentElement ?? null;
  }

  const header = document.querySelector('header > nav[data-header-scroll-nav]')?.parentElement;
  return header?.lastElementChild ?? null;
}

export function getDockAnchorElement(site: Site): Element | null {
  const main = document.querySelector('main');
  if (main) return main;
  if (site === 'twitch') {
    return document.querySelector('.side-nav, [data-a-target="side-nav-bar"]');
  }
  return document.querySelector('aside');
}

export function getDefaultDockLeft(site: Site, gap = 10): number {
  const maxAnchor = window.innerWidth - 200;

  const main = document.querySelector('main');
  if (main) {
    const left = Math.round(main.getBoundingClientRect().left);
    if (left >= 0 && left < maxAnchor) {
      return left + gap;
    }
  }

  const sidebar =
    site === 'twitch'
      ? document.querySelector('.side-nav, [data-a-target="side-nav-bar"]')
      : document.querySelector('aside');

  if (sidebar) {
    const right = Math.round(sidebar.getBoundingClientRect().right);
    if (right >= 0 && right < maxAnchor) {
      return right + gap;
    }
  }

  return gap;
}

export interface VideoCandidateMetrics {
  rect: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
  };
  viewportWidth: number;
  viewportHeight: number;
  paused: boolean;
  readyState: number;
  hasSrc: boolean;
}

const MIN_VIDEO_WIDTH = 200;
const MIN_VIDEO_HEIGHT = 150;
const VISIBLE_SCORE_BASE = 1_000_000_000;

export function scoreVideoCandidate(metrics: VideoCandidateMetrics): number {
  const { rect, viewportWidth, viewportHeight, paused, readyState, hasSrc } = metrics;
  if (rect.width < MIN_VIDEO_WIDTH || rect.height < MIN_VIDEO_HEIGHT) {
    return -1;
  }

  const visibleLeft = Math.max(0, rect.left);
  const visibleRight = Math.min(viewportWidth, rect.right);
  const visibleTop = Math.max(0, rect.top);
  const visibleBottom = Math.min(viewportHeight, rect.bottom);

  const visibleWidth = Math.max(0, visibleRight - visibleLeft);
  const visibleHeight = Math.max(0, visibleBottom - visibleTop);
  const visibleArea = visibleWidth * visibleHeight;
  const totalArea = rect.width * rect.height;

  const playbackMultiplier = !paused && readyState >= 2 ? 1.5 : readyState >= 1 || hasSrc ? 1.1 : 1;

  if (visibleArea > 0) {
    const visibleRatio = visibleArea / totalArea;
    return VISIBLE_SCORE_BASE + visibleArea * (0.5 + 0.5 * visibleRatio) * playbackMultiplier;
  }

  // Offscreen rendered video (e.g. user scrolled down a VOD page): always ranks below visible videos
  const dy = rect.bottom < 0 ? -rect.bottom : rect.top > viewportHeight ? rect.top - viewportHeight : 0;
  const dx = rect.right < 0 ? -rect.right : rect.left > viewportWidth ? rect.left - viewportWidth : 0;
  const distance = Math.hypot(dx, dy);
  return (totalArea * playbackMultiplier) / (1 + distance / 500);
}

export function getActiveVideoElement(): HTMLVideoElement | null {
  const videos = document.querySelectorAll('video');
  let bestVideo: HTMLVideoElement | null = null;
  let bestScore = -1;

  for (const video of videos) {
    const style = window.getComputedStyle(video);
    if (style.display === 'none' || style.visibility === 'hidden') continue;

    const rect = video.getBoundingClientRect();
    const score = scoreVideoCandidate({
      rect,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      paused: video.paused,
      readyState: video.readyState,
      hasSrc: Boolean(video.currentSrc || video.src),
    });

    if (score > bestScore) {
      bestScore = score;
      bestVideo = video;
    }
  }

  return bestVideo;
}

function isSafeEmbedParent(playerBox: Element, parent: HTMLElement): boolean {
  if (parent === document.body || parent === document.documentElement) {
    return false;
  }

  const boxStyle = window.getComputedStyle(playerBox);
  if (boxStyle.position === 'fixed' || boxStyle.position === 'absolute') {
    return false;
  }

  const parentStyle = window.getComputedStyle(parent);
  if (
    parentStyle.display === 'none' ||
    parentStyle.display === 'inline' ||
    parentStyle.display === 'contents' ||
    parentStyle.position === 'fixed'
  ) {
    return false;
  }

  if (parentStyle.display === 'flex' || parentStyle.display === 'inline-flex') {
    if (parentStyle.flexDirection !== 'column' && parentStyle.flexDirection !== 'column-reverse') {
      return false;
    }
  }

  if (parentStyle.display === 'grid' || parentStyle.display === 'inline-grid') {
    const cols = parentStyle.gridTemplateColumns.trim();
    if (cols && cols !== 'none' && cols.split(/\s+/).length > 1) {
      return false;
    }
  }

  if (parentStyle.overflowY === 'hidden' || parentStyle.overflowY === 'clip') {
    const parentRect = parent.getBoundingClientRect();
    const boxRect = playerBox.getBoundingClientRect();
    if (parentRect.height - boxRect.height < 60) {
      return false;
    }
  }

  return true;
}

export interface PlayerEmbedTarget {
  element: Element;
  position: 'afterend' | 'afterbegin';
}

const PLAYER_WIDTH_TOLERANCE = 48;
const PLAYER_HEIGHT_TOLERANCE = 80;
const BELOW_PLAYER_TOLERANCE = 48;

function walkToPlayerBox(startEl: Element, targetRect: DOMRect): Element {
  let playerBox: Element = startEl;

  while (playerBox.parentElement) {
    const parent = playerBox.parentElement;
    if (parent === document.body || parent === document.documentElement || parent.tagName === 'MAIN') {
      break;
    }

    const parentStyle = window.getComputedStyle(parent);
    if (parentStyle.display === 'contents') {
      playerBox = parent;
      continue;
    }

    const parentRect = parent.getBoundingClientRect();
    const isCollapsedWrapper = parentRect.width === 0 || parentRect.height === 0;
    const wrapsTightly =
      isCollapsedWrapper ||
      (Math.abs(parentRect.width - targetRect.width) <= PLAYER_WIDTH_TOLERANCE &&
        Math.abs(parentRect.height - targetRect.height) <= PLAYER_HEIGHT_TOLERANCE);

    if (wrapsTightly) {
      playerBox = parent;
    } else {
      break;
    }
  }

  return playerBox;
}

/**
 * When a site floats the player inside a position:absolute overlay (e.g. Twitch's
 * persistent player on VOD pages, where metadata is pushed down with margin-top),
 * find the content container positioned directly below the player.
 */
function findBelowOutOfFlowPlayerTarget(overlayBox: Element): PlayerEmbedTarget | null {
  // Fast path for Twitch's persistent-player VOD info container
  const channelInfo = document.querySelector('main .channel-info-content');
  if (channelInfo) {
    const style = window.getComputedStyle(channelInfo);
    if (style.display !== 'none' && style.visibility !== 'hidden') {
      return { element: channelInfo, position: 'afterbegin' };
    }
  }

  // Generic fallback: find an in-flow element in the sibling subtree whose top sits at overlayBox.bottom
  const container = overlayBox.parentElement;
  if (!container) return null;

  const overlayRect = overlayBox.getBoundingClientRect();
  const queue: Element[] = [];
  for (const child of container.children) {
    if (child !== overlayBox) {
      queue.push(child);
    }
  }

  let visited = 0;
  const MAX_NODES = 150;

  while (queue.length > 0 && visited < MAX_NODES) {
    const el = queue.shift()!;
    visited++;

    if (el.id === 'lg-main-wrapper') continue;

    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;

    if (style.position !== 'absolute' && style.position !== 'fixed') {
      const rect = el.getBoundingClientRect();
      const startsBelowPlayer =
        Math.abs(rect.top - overlayRect.bottom) <= BELOW_PLAYER_TOLERANCE &&
        Math.abs(rect.left - overlayRect.left) <= BELOW_PLAYER_TOLERANCE &&
        rect.width >= overlayRect.width - PLAYER_WIDTH_TOLERANCE;

      if (startsBelowPlayer) {
        return { element: el, position: 'afterbegin' };
      }
    }

    for (const child of el.children) {
      queue.push(child);
    }
  }

  return null;
}

export function getPlayerEmbedAnchor(): PlayerEmbedTarget | null {
  if (document.fullscreenElement) {
    return null;
  }

  const video = getActiveVideoElement();
  if (!video) {
    return null;
  }

  // Handle out-of-flow persistent player overlays (e.g. Twitch VOD pages) before trying in-flow embedding
  const persistentPlayer = video.closest('.persistent-player');
  if (persistentPlayer) {
    const ppPosition = window.getComputedStyle(persistentPlayer).position;
    if (ppPosition === 'absolute' || ppPosition === 'fixed') {
      return findBelowOutOfFlowPlayerTarget(persistentPlayer);
    }
  }

  const videoRect = video.getBoundingClientRect();
  const playerBox = walkToPlayerBox(video, videoRect);
  const parent = playerBox.parentElement;

  if (parent && isSafeEmbedParent(playerBox, parent)) {
    return { element: playerBox, position: 'afterend' };
  }

  // Fallback for other out-of-flow (position: absolute) player overlays
  const overlayBox =
    persistentPlayer ??
    (window.getComputedStyle(playerBox).position === 'absolute' ? playerBox : null);

  if (overlayBox) {
    return findBelowOutOfFlowPlayerTarget(overlayBox);
  }

  return null;
}

export function getPlayerSeconds(site: Site): number | null {
  let videoElement: HTMLVideoElement | null = null;

  if (site === 'twitch') {
    const videoContainer = document.querySelector('[data-a-target="video-ref"]');
    videoElement = videoContainer?.querySelector('video') ?? null;
  } else {
    const el = document.getElementById('video-player');
    if (el instanceof HTMLVideoElement) {
      videoElement = el;
    }
  }

  if (!videoElement) {
    videoElement = getActiveVideoElement() ?? document.querySelector('video');
  }

  if (!videoElement) {
    return null;
  }

  return Math.floor(videoElement.currentTime);
}
