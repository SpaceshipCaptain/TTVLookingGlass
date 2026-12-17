import { browser } from 'wxt/browser';
import type {
  ApiRequestPayload,
  ApiResponse,
  ClipInfo,
  ExtensionMessage,
  NormalizedUserVideos,
  SerializedApiError,
  Site,
  VideoInfo,
} from './types';

export class ClientApiError extends Error {
  readonly type: SerializedApiError['type'];
  readonly status?: number | null;
  readonly site: Site;

  constructor(err: SerializedApiError) {
    super(err.message);
    this.name = 'ClientApiError';
    this.type = err.type;
    this.status = err.status;
    this.site = err.site;
  }
}

async function sendApiRequest<T>(payload: ApiRequestPayload): Promise<T> {
  const message: ExtensionMessage = { type: 'apiRequest', payload };
  const response = (await browser.runtime.sendMessage(message)) as ApiResponse<T> | undefined;

  if (!response) {
    throw new Error('No response from background script');
  }

  if (response.ok) {
    return response.data;
  }

  if (response.error.type !== 'not_found') {
    console.error('API Error:', response.error);
  }
  throw new ClientApiError(response.error);
}

export function fetchVideoInfo(site: Site, slug: string, username?: string): Promise<VideoInfo> {
  return sendApiRequest<VideoInfo>({ site, queryType: 'video', slug, username });
}

export function fetchClipInfo(site: Site, slug: string): Promise<ClipInfo> {
  return sendApiRequest<ClipInfo>({ site, queryType: 'clip', slug });
}

export function fetchUserVideos(
  site: Site,
  username: string,
  nVods: number,
): Promise<NormalizedUserVideos> {
  return sendApiRequest<NormalizedUserVideos>({ site, queryType: 'userVideos', username, nVods });
}

export function openOptionsPage(): void {
  const message: ExtensionMessage = { type: 'openOptionsPage' };
  void browser.runtime.sendMessage(message);
}
