import type { NormalizedVideo, Site } from './types';

export function dateToSeconds(date: string): number {
  return Math.floor(Date.parse(date) / 1000);
}

export function formatSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return `${hours}h${minutes}m${seconds}s`;
}

export function convertToOrdinal(num: number): string {
  const mod100 = num % 100;
  if (mod100 >= 11 && mod100 <= 13) {
    return `${num}th`;
  }
  switch (num % 10) {
    case 1:
      return `${num}st`;
    case 2:
      return `${num}nd`;
    case 3:
      return `${num}rd`;
    default:
      return `${num}th`;
  }
}

export type VodMatchResult =
  | { status: 'empty' }
  | { status: 'all_older'; count: number }
  | { status: 'older_than_all'; count: number }
  | { status: 'between'; count: number; placement: number }
  | {
      status: 'found';
      count: number;
      placement: number;
      link: string;
      formattedTime: string;
      offsetSeconds: number;
    };

export function findMatchingVod(
  videos: NormalizedVideo[],
  targetTimestamp: number,
  site: Site,
): VodMatchResult {
  if (videos.length === 0) {
    return { status: 'empty' };
  }

  const getStartSeconds = (index: number) => Date.parse(videos[index].createdAt) / 1000;

  if (targetTimestamp > getStartSeconds(0) + videos[0].durationSeconds) {
    return { status: 'all_older', count: videos.length };
  }

  if (targetTimestamp < getStartSeconds(videos.length - 1)) {
    return { status: 'older_than_all', count: videos.length };
  }

  for (let i = 0; i < videos.length; i++) {
    const vodStart = getStartSeconds(i);
    const vodEnd = vodStart + videos[i].durationSeconds;

    if (targetTimestamp < vodStart) {
      continue;
    }

    if (targetTimestamp <= vodEnd) {
      const offsetSeconds = Math.floor(targetTimestamp - vodStart);
      const formattedTime = formatSeconds(offsetSeconds);
      const timeParam = site === 'twitch' ? formattedTime : offsetSeconds.toString();
      const link = `${videos[i].link}?t=${timeParam}`;

      return {
        status: 'found',
        count: videos.length,
        placement: i + 1,
        link,
        formattedTime,
        offsetSeconds,
      };
    }

    return { status: 'between', count: videos.length, placement: i };
  }

  return { status: 'older_than_all', count: videos.length };
}
