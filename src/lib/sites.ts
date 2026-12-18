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
    videoElement = document.querySelector('video');
  }

  if (!videoElement) {
    return null;
  }

  return Math.floor(videoElement.currentTime);
}
