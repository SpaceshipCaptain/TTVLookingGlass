import type {
  ApiErrorType,
  ApiRequestPayload,
  ClipInfo,
  NormalizedUserVideos,
  Site,
  VideoInfo,
} from './types';

const TWITCH_GQL_ENDPOINT = 'https://gql.twitch.tv/gql';
const TWITCH_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';

// Cache Kick username -> numeric channel ID in memory to avoid redundant lookups
const kickChannelIdCache = new Map<string, number>();

async function getKickChannelId(username: string): Promise<number> {
  const key = username.toLowerCase();
  const cached = kickChannelIdCache.get(key);
  if (cached !== undefined) return cached;

  const channelData = await kickApi<KickChannelResponse>(
    `https://kick.com/api/v2/channels/${encodeURIComponent(username)}`,
  );
  if (typeof channelData?.id !== 'number') {
    throw new ApiError('api_error', 'Kick channel response missing id', null, 'kick');
  }
  kickChannelIdCache.set(key, channelData.id);
  return channelData.id;
}

export class ApiError extends Error {
  readonly type: ApiErrorType;
  readonly status: number | null;
  readonly site: Site;

  constructor(type: ApiErrorType, message: string, status: number | null, site: Site) {
    super(message);
    this.name = 'ApiError';
    this.type = type;
    this.status = status;
    this.site = site;
  }
}

// --- Raw API response shapes ---

interface TwitchGqlResponse<T> {
  data?: T;
  errors?: Array<{ message?: string }>;
}

interface TwitchVideoGqlData {
  video: {
    createdAt: string;
    broadcastType: string;
  } | null;
}

interface TwitchClipGqlData {
  clip: {
    broadcaster: { login: string };
    createdAt: string;
    videoOffsetSeconds: number | null;
    video: { id: string; createdAt: string } | null;
  } | null;
}

interface TwitchUserVideosGqlData {
  user: {
    login: string;
    displayName: string;
    videos: {
      edges: Array<{
        node: {
          id: string;
          createdAt: string;
          lengthSeconds: number;
        };
      }>;
    };
  } | null;
}

interface KickChannelResponse {
  id: number;
}

interface KickWebVideoItem {
  id: string;
  start_time: string;
  duration: number;
  is_live?: boolean;
}

interface KickWebVideosResponse {
  data: KickWebVideoItem[];
}

interface KickWebClipResponse {
  data: {
    channel: {
      id: number;
      slug: string;
      username: string;
    };
    created_at: string;
    started_at?: string | null;
    video?: {
      id: string;
      offset?: number | null;
    } | null;
  };
}

// --- GraphQL Queries (using variables to prevent injection) ---

const VIDEO_QUERY = `
  query GetVideo($id: ID!) {
    video(id: $id) {
      createdAt
      broadcastType
    }
  }
`;

const CLIP_QUERY = `
  query GetClip($slug: ID!) {
    clip(slug: $slug) {
      broadcaster {
        login
      }
      createdAt
      videoOffsetSeconds
      video {
        id
        createdAt
      }
    }
  }
`;

const USER_VIDEOS_QUERY = `
  query GetUserVideos($login: String!, $first: Int!) {
    user(login: $login) {
      videos(first: $first, type: ARCHIVE) {
        edges {
          node {
            id
            createdAt
            lengthSeconds
          }
        }
      }
      login
      displayName
    }
  }
`;

// --- Fetch helpers ---

async function twitchApi<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  try {
    const response = await fetch(TWITCH_GQL_ENDPOINT, {
      method: 'POST',
      headers: {
        'Client-Id': TWITCH_CLIENT_ID,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    });

    if (!response.ok) {
      throw new ApiError(
        'api_error',
        `Twitch API error: ${response.status}`,
        response.status,
        'twitch',
      );
    }

    const json = (await response.json()) as TwitchGqlResponse<T>;
    if (json.errors && !json.data) {
      throw new ApiError(
        'api_error',
        `Twitch GQL error: ${json.errors[0]?.message ?? 'Unknown error'}`,
        null,
        'twitch',
      );
    }

    if (!json.data) {
      throw new ApiError('api_error', 'Twitch API returned empty data', null, 'twitch');
    }

    return json.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new ApiError('network_error', `Failed to connect to Twitch: ${message}`, null, 'twitch');
  }
}

async function kickApi<T>(endpoint: string): Promise<T> {
  try {
    const response = await fetch(endpoint);

    if (!response.ok) {
      if (response.status === 404) {
        throw new ApiError('not_found', 'Resource not found on Kick', 404, 'kick');
      }
      throw new ApiError(
        'api_error',
        `Kick API error: ${response.status}`,
        response.status,
        'kick',
      );
    }

    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new ApiError('network_error', `Failed to connect to Kick: ${message}`, null, 'kick');
  }
}

// --- Normalizers ---

function normalizeTwitchUserVideos(data: TwitchUserVideosGqlData): NormalizedUserVideos {
  if (!data.user) {
    throw new ApiError('not_found', 'Twitch user not found', 404, 'twitch');
  }

  return {
    login: data.user.login,
    displayName: data.user.displayName,
    videos: data.user.videos.edges.map((edge) => ({
      link: `https://twitch.tv/videos/${edge.node.id}`,
      createdAt: edge.node.createdAt,
      durationSeconds: edge.node.lengthSeconds,
    })),
  };
}

function normalizeKickUserVideos(
  data: KickWebVideoItem[],
  username: string,
): NormalizedUserVideos {
  return {
    login: username,
    displayName: username,
    videos: data.map((videoData) => {
      let durationSeconds: number;
      if (videoData.is_live && videoData.duration === 0) {
        const startTime = Date.parse(videoData.start_time);
        durationSeconds = Math.max(0, Math.floor((Date.now() - startTime) / 1000));
      } else {
        durationSeconds = videoData.duration;
      }

      return {
        link: `https://kick.com/${encodeURIComponent(username)}/videos/${encodeURIComponent(videoData.id)}`,
        createdAt: videoData.start_time,
        durationSeconds,
      };
    }),
  };
}

function shapeTwitchVideo(data: TwitchVideoGqlData): VideoInfo {
  if (!data.video) {
    throw new ApiError('not_found', 'Twitch video not found', 404, 'twitch');
  }
  return {
    createdAt: data.video.createdAt,
    broadcastType: data.video.broadcastType,
  };
}

function shapeTwitchClip(data: TwitchClipGqlData): ClipInfo {
  if (!data.clip) {
    throw new ApiError('not_found', 'Twitch clip not found', 404, 'twitch');
  }
  return {
    login: data.clip.broadcaster.login,
    createdAt: data.clip.createdAt,
    vodOffsetSeconds: data.clip.videoOffsetSeconds,
    vod: data.clip.video,
  };
}

function shapeKickVideo(data: KickWebVideoItem): VideoInfo {
  return {
    createdAt: data.start_time,
  };
}

function shapeKickClip(clipData: KickWebClipResponse): ClipInfo {
  const clip = clipData?.data;
  if (!clip || !clip.channel) {
    throw new ApiError('not_found', 'Kick clip not found', 404, 'kick');
  }
  return {
    login: clip.channel.slug,
    createdAt: clip.created_at,
    vodOffsetSeconds: 0,
    vod: clip.started_at ? { id: clip.video?.id, createdAt: clip.started_at } : null,
  };
}

// --- Request Router ---

export async function handleApiRequest(
  payload: ApiRequestPayload,
): Promise<VideoInfo | ClipInfo | NormalizedUserVideos> {
  if (payload.site === 'twitch') {
    if (payload.queryType === 'video') {
      const raw = await twitchApi<TwitchVideoGqlData>(VIDEO_QUERY, { id: payload.slug });
      return shapeTwitchVideo(raw);
    }
    if (payload.queryType === 'clip') {
      const raw = await twitchApi<TwitchClipGqlData>(CLIP_QUERY, { slug: payload.slug });
      return shapeTwitchClip(raw);
    }
    if (payload.queryType === 'userVideos') {
      const raw = await twitchApi<TwitchUserVideosGqlData>(USER_VIDEOS_QUERY, {
        login: payload.username,
        first: payload.nVods,
      });
      return normalizeTwitchUserVideos(raw);
    }
  }

  if (payload.site === 'kick') {
    if (payload.queryType === 'video') {
      const channelId = await getKickChannelId(payload.username ?? '');
      const raw = await kickApi<KickWebVideosResponse>(
        `https://web.kick.com/api/v1/channels/${channelId}/videos`,
      );
      const videos = Array.isArray(raw?.data) ? raw.data : [];
      const video = videos.find((v) => v.id === payload.slug);
      if (!video) {
        throw new ApiError(
          'not_found',
          `No Kick video found for slug: ${payload.slug}`,
          404,
          'kick',
        );
      }
      return shapeKickVideo(video);
    }

    if (payload.queryType === 'clip') {
      const clipData = await kickApi<KickWebClipResponse>(
        `https://web.kick.com/api/v1/clips/${encodeURIComponent(payload.slug)}`,
      );

      if (clipData?.data?.channel?.slug && typeof clipData.data.channel.id === 'number') {
        kickChannelIdCache.set(clipData.data.channel.slug.toLowerCase(), clipData.data.channel.id);
      }

      return shapeKickClip(clipData);
    }

    if (payload.queryType === 'userVideos') {
      const channelId = await getKickChannelId(payload.username);
      const raw = await kickApi<KickWebVideosResponse>(
        `https://web.kick.com/api/v1/channels/${channelId}/videos`,
      );
      const videos = Array.isArray(raw?.data) ? raw.data : [];
      return normalizeKickUserVideos(videos, payload.username);
    }
  }

  throw new ApiError('unknown', 'Unsupported API request', null, payload.site);
}
