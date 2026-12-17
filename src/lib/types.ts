export type Site = 'twitch' | 'kick';

export interface UserOptions {
  instantOpen: boolean;
  createClipLink: boolean;
  disableAutocomplete: boolean;
  twitchClipOffset: number;
  kickClipOffset: number;
}

export type SuggestionsMap = Record<Site, Record<string, number>>;

export type ApiErrorType = 'not_found' | 'api_error' | 'network_error' | 'unknown';

export interface SerializedApiError {
  message: string;
  type: ApiErrorType;
  status?: number | null;
  site: Site;
}

export interface NormalizedVideo {
  link: string;
  createdAt: string;
  durationSeconds: number;
}

export interface NormalizedUserVideos {
  login: string;
  displayName: string;
  videos: NormalizedVideo[];
}

export interface VideoInfo {
  createdAt: string;
  broadcastType?: string;
}

export interface ClipInfo {
  login: string;
  createdAt: string;
  vodOffsetSeconds: number | null;
  vod: {
    id?: string;
    createdAt: string;
  } | null;
}

export type ApiRequestPayload =
  | {
      site: Site;
      queryType: 'video';
      slug: string;
      username?: string;
    }
  | {
      site: Site;
      queryType: 'clip';
      slug: string;
    }
  | {
      site: Site;
      queryType: 'userVideos';
      username: string;
      nVods: number;
    };

export type ExtensionMessage =
  | { type: 'openOptionsPage' }
  | { type: 'apiRequest'; payload: ApiRequestPayload };

export type ApiResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: SerializedApiError };
