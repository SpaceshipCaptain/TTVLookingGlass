import { describe, expect, test } from 'bun:test';
import { getTopSuggestion } from '../src/lib/autocomplete';
import {
  detectSite,
  getKickVideoUsername,
  getUrlSlug,
  isClipPage,
  isVideoPage,
  scoreVideoCandidate,
} from '../src/lib/sites';
import type { NormalizedVideo, SuggestionsMap } from '../src/lib/types';
import {
  convertToOrdinal,
  dateToSeconds,
  findMatchingVod,
  formatSeconds,
} from '../src/lib/vodSync';

describe('vodSync', () => {
  test('formatSeconds formats hours, minutes, and seconds', () => {
    expect(formatSeconds(0)).toBe('0h0m0s');
    expect(formatSeconds(65)).toBe('0h1m5s');
    expect(formatSeconds(3661)).toBe('1h1m1s');
    expect(formatSeconds(-10)).toBe('0h0m0s');
  });

  test('convertToOrdinal handles teen and standard suffixes', () => {
    expect(convertToOrdinal(1)).toBe('1st');
    expect(convertToOrdinal(2)).toBe('2nd');
    expect(convertToOrdinal(3)).toBe('3rd');
    expect(convertToOrdinal(4)).toBe('4th');
    expect(convertToOrdinal(11)).toBe('11th');
    expect(convertToOrdinal(12)).toBe('12th');
    expect(convertToOrdinal(13)).toBe('13th');
    expect(convertToOrdinal(21)).toBe('21st');
    expect(convertToOrdinal(112)).toBe('112th');
  });

  const sampleVods: NormalizedVideo[] = [
    // Newest VOD: 2026-01-03 10:00:00Z -> 12:00:00Z (7200s)
    {
      link: 'https://twitch.tv/videos/300',
      createdAt: '2026-01-03T10:00:00Z',
      durationSeconds: 7200,
    },
    // Older VOD: 2026-01-01 10:00:00Z -> 12:00:00Z (7200s)
    {
      link: 'https://twitch.tv/videos/100',
      createdAt: '2026-01-01T10:00:00Z',
      durationSeconds: 7200,
    },
  ];

  test('findMatchingVod returns empty when no VODs exist', () => {
    expect(findMatchingVod([], dateToSeconds('2026-01-02T10:00:00Z'), 'twitch')).toEqual({
      status: 'empty',
    });
  });

  test('findMatchingVod returns all_older when timestamp is after newest VOD', () => {
    const ts = dateToSeconds('2026-01-04T00:00:00Z');
    expect(findMatchingVod(sampleVods, ts, 'twitch')).toEqual({
      status: 'all_older',
      count: 2,
    });
  });

  test('findMatchingVod returns older_than_all when timestamp is before oldest VOD', () => {
    const ts = dateToSeconds('2025-12-31T00:00:00Z');
    expect(findMatchingVod(sampleVods, ts, 'twitch')).toEqual({
      status: 'older_than_all',
      count: 2,
    });
  });

  test('findMatchingVod returns between when timestamp falls in gap between VODs', () => {
    const ts = dateToSeconds('2026-01-02T10:00:00Z');
    expect(findMatchingVod(sampleVods, ts, 'twitch')).toEqual({
      status: 'between',
      count: 2,
      placement: 1,
    });
  });

  test('findMatchingVod formats Twitch timestamp links with h/m/s', () => {
    const ts = dateToSeconds('2026-01-01T11:05:30Z');
    const result = findMatchingVod(sampleVods, ts, 'twitch');
    expect(result).toEqual({
      status: 'found',
      count: 2,
      placement: 2,
      link: 'https://twitch.tv/videos/100?t=1h5m30s',
      formattedTime: '1h5m30s',
      offsetSeconds: 3930,
    });
  });

  test('findMatchingVod matches exact end timestamp of newest VOD', () => {
    const ts = dateToSeconds('2026-01-03T12:00:00Z');
    const result = findMatchingVod(sampleVods, ts, 'twitch');
    expect(result).toEqual({
      status: 'found',
      count: 2,
      placement: 1,
      link: 'https://twitch.tv/videos/300?t=2h0m0s',
      formattedTime: '2h0m0s',
      offsetSeconds: 7200,
    });
  });

  test('findMatchingVod formats Kick timestamp links with raw seconds', () => {
    const kickVods: NormalizedVideo[] = [
      {
        link: 'https://kick.com/streamer-one/videos/abc-123',
        createdAt: '2026-01-03T10:00:00Z',
        durationSeconds: 3600,
      },
    ];
    const ts = dateToSeconds('2026-01-03T10:10:05Z');
    const result = findMatchingVod(kickVods, ts, 'kick');
    expect(result).toEqual({
      status: 'found',
      count: 1,
      placement: 1,
      link: 'https://kick.com/streamer-one/videos/abc-123?t=605',
      formattedTime: '0h10m5s',
      offsetSeconds: 605,
    });
  });
});

describe('autocomplete', () => {
  const suggestions: SuggestionsMap = {
    twitch: {
      shroud: 5,
      sodapoppin: 12,
      summit1g: 8,
    },
    kick: {
      'some-user': 3,
      shroud: 1,
    },
  };

  test('ranks suggestions by frequency per site', () => {
    expect(getTopSuggestion('s', suggestions, 'twitch')).toBe('sodapoppin');
    expect(getTopSuggestion('su', suggestions, 'twitch')).toBe('summit1g');
    expect(getTopSuggestion('s', suggestions, 'kick')).toBe('some-user');
  });

  test('returns empty string for empty prefix or no match', () => {
    expect(getTopSuggestion('', suggestions, 'twitch')).toBe('');
    expect(getTopSuggestion('zzz', suggestions, 'twitch')).toBe('');
  });
});

describe('sites', () => {
  test('detects Twitch and Kick hostnames', () => {
    expect(detectSite('www.twitch.tv')).toBe('twitch');
    expect(detectSite('kick.com')).toBe('kick');
    expect(detectSite('example.com')).toBeNull();
  });

  test('parses URL slugs and Kick usernames', () => {
    expect(getUrlSlug('/videos/123456789')).toBe('123456789');
    expect(getUrlSlug('/videos/123456789/')).toBe('123456789');
    expect(getKickVideoUsername('/cool-streamer/videos/uuid-1')).toBe('cool-streamer');
  });

  test('identifies clip and video pages', () => {
    expect(
      isClipPage('twitch', { hostname: 'www.twitch.tv', pathname: '/user/clip/Slug' } as Location),
    ).toBe(true);
    expect(
      isVideoPage('twitch', { hostname: 'www.twitch.tv', pathname: '/videos/999' } as Location),
    ).toBe(true);
    expect(
      isClipPage('kick', { hostname: 'kick.com', pathname: '/user/clips/clip_123' } as Location),
    ).toBe(true);
    expect(
      isVideoPage('kick', { hostname: 'kick.com', pathname: '/user/videos/vid_123' } as Location),
    ).toBe(true);
  });

  test('rejects channel videos tabs, clip lists, and /video* usernames', () => {
    expect(
      isVideoPage('twitch', { hostname: 'www.twitch.tv', pathname: '/shroud/videos' } as Location),
    ).toBe(false);
    expect(
      isVideoPage('twitch', {
        hostname: 'www.twitch.tv',
        pathname: '/videogamedunkey',
      } as Location),
    ).toBe(false);
    expect(
      isVideoPage('twitch', { hostname: 'www.twitch.tv', pathname: '/videos/' } as Location),
    ).toBe(false);
    expect(
      isClipPage('twitch', { hostname: 'www.twitch.tv', pathname: '/user/clip/' } as Location),
    ).toBe(false);
    expect(
      isVideoPage('kick', { hostname: 'kick.com', pathname: '/user/videos/' } as Location),
    ).toBe(false);
    expect(
      isClipPage('kick', { hostname: 'kick.com', pathname: '/user/clips/' } as Location),
    ).toBe(false);
  });

  test('scoreVideoCandidate ignores tiny videos and prefers visible playing video over offscreen clips', () => {
    const tiny = scoreVideoCandidate({
      rect: { top: 0, bottom: 100, left: 0, right: 160, width: 160, height: 100 },
      viewportWidth: 1920,
      viewportHeight: 1080,
      paused: false,
      readyState: 4,
      hasSrc: true,
    });
    expect(tiny).toBe(-1);

    const prevOffscreenClip = scoreVideoCandidate({
      rect: { top: -900, bottom: -100, left: 200, right: 1480, width: 1280, height: 800 },
      viewportWidth: 1920,
      viewportHeight: 1080,
      paused: true,
      readyState: 4,
      hasSrc: true,
    });

    const activeVisibleClip = scoreVideoCandidate({
      rect: { top: 60, bottom: 780, left: 200, right: 1480, width: 1280, height: 720 },
      viewportWidth: 1920,
      viewportHeight: 1080,
      paused: false,
      readyState: 4,
      hasSrc: true,
    });

    const pausedVisibleClip = scoreVideoCandidate({
      rect: { top: 60, bottom: 780, left: 200, right: 1480, width: 1280, height: 720 },
      viewportWidth: 1920,
      viewportHeight: 1080,
      paused: true,
      readyState: 4,
      hasSrc: true,
    });

    expect(prevOffscreenClip).toBeGreaterThan(0);
    expect(activeVisibleClip).toBeGreaterThan(prevOffscreenClip);
    expect(activeVisibleClip).toBeGreaterThan(pausedVisibleClip);
    expect(pausedVisibleClip).toBeGreaterThan(prevOffscreenClip);
  });
});
