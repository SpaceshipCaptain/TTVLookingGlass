import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import { ApiError, handleApiRequest } from '../lib/api';
import type { ApiResponse, ExtensionMessage } from '../lib/types';

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((rawMessage, _sender, sendResponse) => {
    const message = rawMessage as ExtensionMessage | undefined;
    if (!message || typeof message !== 'object') return;

    if (message.type === 'openOptionsPage') {
      void browser.runtime.openOptionsPage();
      return;
    }

    if (message.type === 'apiRequest') {
      handleApiRequest(message.payload)
        .then((data) => {
          const res: ApiResponse = { ok: true, data };
          sendResponse(res);
        })
        .catch((err: unknown) => {
          const isApiError = err instanceof ApiError;
          const res: ApiResponse = {
            ok: false,
            error: {
              message: err instanceof Error ? err.message : String(err),
              type: isApiError ? err.type : 'unknown',
              status: isApiError ? err.status : null,
              site: message.payload.site,
            },
          };
          sendResponse(res);
        });
      return true;
    }
  });
});
