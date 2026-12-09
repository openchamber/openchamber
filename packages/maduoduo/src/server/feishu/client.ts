import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_TIMEOUT_MS = 15000;
const FEISHU_BASE_URL = 'https://open.feishu.cn';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.tiff', '.ico']);

export interface FeishuCredentials {
  appId: string;
  appSecret: string;
}

export interface FeishuSendParams extends FeishuCredentials {
  receiveIdType?: string;
  receiveId: string;
}

export type FeishuTenantAccessTokenResult =
  | { ok: true; token: string; expireSeconds?: number }
  | { ok: false; error: string; code?: unknown };

export type FeishuSendResult =
  | { ok: true; messageId: string; stage: 'delivery' }
  | { ok: false; error: string; stage: 'token' | 'delivery'; code?: unknown };

export type FeishuActionResult = { ok: true } | { ok: false; error: string };

export type FeishuUploadResult = { ok: true; key: string } | { ok: false; error: string };

export interface FeishuSendMessageParams extends FeishuSendParams {
  msgType: string;
  content: unknown;
}

export interface FeishuSendTextParams extends FeishuSendParams {
  text: string;
}

export interface FeishuSendCardParams extends FeishuSendParams {
  card?: unknown;
}

export interface FeishuAddReactionParams extends FeishuCredentials {
  messageId: string;
  emojiType?: string;
}

export interface FeishuUploadParams extends FeishuCredentials {
  filePath: string;
}

export interface FeishuSendImageParams extends FeishuSendParams {
  imageKey: string;
}

export interface FeishuSendFileParams extends FeishuSendParams {
  fileKey: string;
}

export interface FeishuClient {
  getTenantAccessToken: (credentials: FeishuCredentials) => Promise<FeishuTenantAccessTokenResult>;
  sendMessage: (params: FeishuSendMessageParams) => Promise<FeishuSendResult>;
  sendText: (params: FeishuSendTextParams) => Promise<FeishuSendResult>;
  sendCard: (params: FeishuSendCardParams) => Promise<FeishuSendResult>;
  addReaction: (params: FeishuAddReactionParams) => Promise<FeishuActionResult>;
  uploadImage: (params: FeishuUploadParams) => Promise<FeishuUploadResult>;
  uploadFile: (params: FeishuUploadParams) => Promise<FeishuUploadResult>;
  sendImage: (params: FeishuSendImageParams) => Promise<FeishuSendResult>;
  sendFile: (params: FeishuSendFileParams) => Promise<FeishuSendResult>;
  clearTokenCache: () => void;
}

export interface FeishuClientOptions {
  fetchImpl?: typeof fetch;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  (value !== null && typeof value === 'object' ? value as Record<string, unknown> : null);

const readString = (record: Record<string, unknown> | null, key: string): string => {
  const value = record?.[key];
  return typeof value === 'string' ? value : '';
};

const messageOf = (error: unknown): string => {
  if (!error || typeof error !== 'object') {
    return typeof error === 'string' ? error : '';
  }
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' ? message : '';
};

const readJson = async (response: Response): Promise<unknown> => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

export const isImagePath = (filePath: unknown): boolean =>
  IMAGE_EXTENSIONS.has(path.extname(String(filePath || '')).toLowerCase());

export const createFeishuClient = ({ fetchImpl }: FeishuClientOptions = {}): FeishuClient => {
  const doFetch: typeof fetch = typeof fetchImpl === 'function' ? fetchImpl : fetch;

  // tenant_access_token is valid for ~2 hours. Cache per credential and
  // refresh shortly before expiry to avoid holding an expired token.
  const tokenCache = new Map<string, { token: string; expiresAt: number }>();
  const TOKEN_SAFETY_WINDOW_MS = 5 * 60 * 1000;

  const getTenantAccessToken = async ({ appId, appSecret }: FeishuCredentials): Promise<FeishuTenantAccessTokenResult> => {
    const key = `${appId}|${appSecret}`;
    const cached = tokenCache.get(key);
    if (cached && cached.expiresAt - TOKEN_SAFETY_WINDOW_MS > Date.now()) {
      return { ok: true, token: cached.token };
    }
    if (!appId || !appSecret) {
      return { ok: false, error: 'missing_credentials' };
    }

    let response: Response;
    try {
      response = await doFetch(`${FEISHU_BASE_URL}/open-apis/auth/v3/tenant_access_token/internal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      });
    } catch (error) {
      return { ok: false, error: messageOf(error) || 'network_error' };
    }

    const payload = asRecord(await readJson(response));
    const token = readString(payload, 'tenant_access_token');
    if (!response.ok || payload?.code !== 0 || !token) {
      const message = readString(payload, 'msg') || `token_request_failed_${response.status}`;
      return { ok: false, error: message, code: payload?.code };
    }
    const rawExpire = payload?.expire;
    const expireSeconds = typeof rawExpire === 'number' && Number.isFinite(rawExpire) ? rawExpire : 7200;
    tokenCache.set(key, { token, expiresAt: Date.now() + expireSeconds * 1000 });
    return { ok: true, token, expireSeconds };
  };

  const sendMessage = async ({
    appId,
    appSecret,
    receiveIdType,
    receiveId,
    msgType,
    content,
  }: FeishuSendMessageParams): Promise<FeishuSendResult> => {
    const tokenResult = await getTenantAccessToken({ appId, appSecret });
    if (!tokenResult.ok) {
      return { ok: false, error: tokenResult.error, stage: 'token' };
    }
    if (!receiveId) {
      return { ok: false, error: 'missing_receive_id', stage: 'delivery' };
    }

    const query = new URLSearchParams({ receive_id_type: receiveIdType || 'chat_id' });
    let response: Response;
    try {
      response = await doFetch(`${FEISHU_BASE_URL}/open-apis/im/v1/messages?${query.toString()}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Authorization: `Bearer ${tokenResult.token}`,
        },
        body: JSON.stringify({
          receive_id: receiveId,
          msg_type: msgType,
          content: JSON.stringify(content),
        }),
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      });
    } catch (error) {
      return { ok: false, error: messageOf(error) || 'network_error', stage: 'delivery' };
    }

    const payload = asRecord(await readJson(response));
    if (!response.ok || payload?.code !== 0) {
      const message = readString(payload, 'msg') || `send_failed_${response.status}`;
      return { ok: false, error: message, code: payload?.code, stage: 'delivery' };
    }
    const messageId = readString(asRecord(payload?.data), 'message_id');
    return { ok: true, messageId, stage: 'delivery' };
  };

  const sendText = (params: FeishuSendTextParams): Promise<FeishuSendResult> =>
    sendMessage({ ...params, msgType: 'text', content: { text: params.text } });

  const sendCard = (params: FeishuSendCardParams): Promise<FeishuSendResult> =>
    sendMessage({ ...params, msgType: 'interactive', content: params.card });

  const addReaction = async ({ appId, appSecret, messageId, emojiType = 'OK' }: FeishuAddReactionParams): Promise<FeishuActionResult> => {
    const tokenResult = await getTenantAccessToken({ appId, appSecret });
    if (!tokenResult.ok) return { ok: false, error: tokenResult.error };
    try {
      const response = await doFetch(`${FEISHU_BASE_URL}/open-apis/im/v1/messages/${encodeURIComponent(messageId)}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Bearer ${tokenResult.token}` },
        body: JSON.stringify({ reaction_type: { emoji_type: emojiType } }),
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      });
      const payload = asRecord(await readJson(response));
      return response.ok && payload?.code === 0
        ? { ok: true }
        : { ok: false, error: readString(payload, 'msg') || `status_${response.status}` };
    } catch (error) {
      return { ok: false, error: messageOf(error) || 'network_error' };
    }
  };

  const upload = async ({ appId, appSecret, endpoint, filePath, fields }: FeishuUploadParams & {
    endpoint: string;
    fields?: Record<string, unknown>;
  }): Promise<FeishuUploadResult> => {
    const tokenResult = await getTenantAccessToken({ appId, appSecret });
    if (!tokenResult.ok) return { ok: false, error: tokenResult.error };
    try {
      const buffer = fs.readFileSync(filePath);
      const form = new FormData();
      for (const [key, value] of Object.entries(fields || {})) {
        form.append(key, String(value));
      }
      form.append('file', new Blob([new Uint8Array(buffer)]), path.basename(filePath));
      const response = await doFetch(`${FEISHU_BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenResult.token}` },
        body: form,
        signal: AbortSignal.timeout(60000),
      });
      const payload = asRecord(await readJson(response));
      if (!response.ok || payload?.code !== 0) {
        return { ok: false, error: readString(payload, 'msg') || `status_${response.status}` };
      }
      const data = asRecord(payload?.data);
      return { ok: true, key: readString(data, 'image_key') || readString(data, 'file_key') || '' };
    } catch (error) {
      return { ok: false, error: messageOf(error) || 'upload_failed' };
    }
  };

  const uploadImage = (params: FeishuUploadParams): Promise<FeishuUploadResult> =>
    upload({ ...params, endpoint: '/open-apis/im/v1/images', fields: { image_type: 'message' } });
  const uploadFile = (params: FeishuUploadParams): Promise<FeishuUploadResult> =>
    upload({
      ...params,
      endpoint: '/open-apis/im/v1/files',
      fields: { file_type: 'stream', file_name: path.basename(params.filePath) },
    });

  const sendImage = (params: FeishuSendImageParams): Promise<FeishuSendResult> =>
    sendMessage({ ...params, msgType: 'image', content: { image_key: params.imageKey } });
  const sendFile = (params: FeishuSendFileParams): Promise<FeishuSendResult> =>
    sendMessage({ ...params, msgType: 'file', content: { file_key: params.fileKey } });

  const clearTokenCache = (): void => tokenCache.clear();

  return {
    getTenantAccessToken,
    sendMessage,
    sendText,
    sendCard,
    addReaction,
    uploadImage,
    uploadFile,
    sendImage,
    sendFile,
    clearTokenCache,
  };
};
