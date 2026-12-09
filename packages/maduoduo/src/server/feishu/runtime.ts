import { isFeishuReceiveIdType } from './store.js';
import type { FeishuConfig, FeishuReceive, FeishuReceiveIdType, FeishuStore } from './store.js';
import { buildSessionCard } from './card.js';
import type { FeishuCard, FeishuCardKind } from './card.js';
import type { FeishuClient, FeishuSendResult } from './client.js';
import type {
  FeishuIncomingMessage,
  FeishuLogger,
  FeishuLongConnection,
  FeishuLongConnectionStartResult,
  FeishuLongConnectionStatus,
} from './long-connection.js';

const DEFAULT_BIND_TIMEOUT_MS = 120000;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  (value !== null && typeof value === 'object' ? value as Record<string, unknown> : null);

const toTrimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const messageOf = (error: unknown): string => {
  if (!error || typeof error !== 'object') {
    return typeof error === 'string' ? error : '';
  }
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' ? message : '';
};

export type FeishuMessageHandler = (message: FeishuIncomingMessage) => void | Promise<void>;
export type FeishuCardActionHandler = (data: unknown) => void | Promise<void>;

export interface FeishuRuntimeOptions {
  store: FeishuStore;
  client: FeishuClient;
  longConnection: FeishuLongConnection;
  logger?: FeishuLogger;
  getPublicBaseUrl?: () => string;
  env?: Record<string, string | undefined>;
}

export interface FeishuNotificationPayload {
  title?: string;
  body?: string;
  sessionName?: string;
  projectName?: string;
  modelName?: string;
  sessionId?: string;
}

export type FeishuTestResult =
  | { ok: true; stage: 'token'; delivered: false; note: string }
  | { ok: true; stage: 'delivery'; delivered: true; messageId: string }
  | { ok: false; stage: 'token' | 'delivery'; error: string; tokenValid?: boolean };

export type FeishuStartBindResult =
  | { ok: true; alreadyActive: true }
  | { ok: true; started: true; expiresAt: number }
  | { ok: false; error: string };

export type FeishuNotificationResult =
  | FeishuSendResult
  | { skipped: true; reason: 'disabled' | 'not_configured' };

export interface FeishuRuntimeBindingStatus {
  active: boolean;
  startedAt: number | null;
  expiresAt: number | null;
  error: string | null;
  captured: boolean;
}

export interface FeishuRuntimeStatus {
  configured: boolean;
  appId: string;
  bound: boolean;
  receive: FeishuReceive | null;
  notifyOnCompletion: boolean;
  notifyOnError: boolean;
  deepLinkAvailable: boolean;
  persistent: boolean;
  binding: FeishuRuntimeBindingStatus;
  longConnection: FeishuLongConnectionStatus;
}

export interface FeishuRuntime {
  getConfig: () => FeishuConfig;
  saveConfig: (patch?: unknown) => FeishuConfig;
  test: (override?: unknown) => Promise<FeishuTestResult>;
  startBind: (options?: { timeoutMs?: number }) => Promise<FeishuStartBindResult>;
  unbind: () => FeishuConfig;
  getStatus: () => FeishuRuntimeStatus;
  buildSessionUrl: (sessionId: string) => string;
  sendCompletion: (payload?: FeishuNotificationPayload) => Promise<FeishuNotificationResult>;
  sendError: (payload?: FeishuNotificationPayload) => Promise<FeishuNotificationResult>;
  shouldSendCompletion: () => boolean;
  shouldSendError: () => boolean;
  setPersistent: (enabled: boolean) => void;
  setMessageHandler: (handler?: FeishuMessageHandler | null) => void;
  setCardActionHandler: (handler?: FeishuCardActionHandler | null) => void;
  ensureConnection: () => Promise<FeishuLongConnectionStartResult>;
  reconnect: () => Promise<FeishuLongConnectionStartResult>;
  shutdown: () => void;
}

interface BindState {
  active: boolean;
  startedAt: number;
  expiresAt: number;
  error: string | null;
  captured: boolean;
}

export const createFeishuRuntime = ({
  store,
  client,
  longConnection,
  logger = console,
  getPublicBaseUrl,
  env = process.env,
}: FeishuRuntimeOptions): FeishuRuntime => {
  if (!store || !client || !longConnection) {
    throw new Error('createFeishuRuntime requires store, client and longConnection');
  }

  let bindState: BindState = { active: false, startedAt: 0, expiresAt: 0, error: null, captured: false };
  let bindTimer: ReturnType<typeof setTimeout> | null = null;
  let persistentEnabled = false;
  let messageHandler: FeishuMessageHandler | null = null;
  let cardActionHandler: FeishuCardActionHandler | null = null;

  const clearBindTimer = (): void => {
    if (bindTimer) {
      clearTimeout(bindTimer);
      bindTimer = null;
    }
  };

  const resolvePublicBaseUrl = (): string => {
    const configured = toTrimmed(env.OPENCHAMBER_PUBLIC_URL);
    if (configured) return configured.replace(/\/+$/, '');
    const tunnelUrl = typeof getPublicBaseUrl === 'function' ? toTrimmed(getPublicBaseUrl()) : '';
    if (tunnelUrl) return tunnelUrl.replace(/\/+$/, '');
    return '';
  };

  const buildSessionUrl = (sessionId: string): string => {
    const base = resolvePublicBaseUrl();
    if (!base) return '';
    if (!sessionId) return base;
    return `${base}/?session=${encodeURIComponent(sessionId)}`;
  };

  const getConfig = (): FeishuConfig => store.read();

  const stopConnection = (): void => {
    try {
      longConnection.stop();
    } catch (error) {
      logger.warn?.('[feishu] failed to stop long connection:', messageOf(error) || error);
    }
  };

  const captureBind = (incoming: FeishuIncomingMessage): void => {
    const receiveIdType: FeishuReceiveIdType = incoming.chatId ? 'chat_id' : 'open_id';
    const receiveId = incoming.chatId || incoming.openId;
    const config = store.read();
    store.update((current) => ({
      ...current,
      receive: {
        openId: incoming.openId,
        chatId: incoming.chatId,
        receiveId,
        receiveIdType,
        chatType: incoming.chatType,
        name: incoming.chatType === 'p2p' ? '与机器人的单聊' : '群会话',
        discoveredAt: Date.now(),
      },
    }));
    bindState = { ...bindState, active: false, captured: true, error: null };
    clearBindTimer();
    if (!persistentEnabled) stopConnection();
    // 1.x passed the confirmation card as a second argument, which the
    // single-parameter client ignored (content stayed undefined). Keep the send
    // attempt cardless so the confirmation stays the same silent no-op.
    void client.sendCard({
      appId: config.appId,
      appSecret: config.appSecret,
      receiveIdType,
      receiveId,
    }).catch((error) => logger.warn?.('[feishu] bind confirmation card failed:', messageOf(error) || error));
  };

  const finishBind = (error: string | null): void => {
    clearBindTimer();
    if (!persistentEnabled) stopConnection();
    bindState = {
      active: false,
      startedAt: bindState.startedAt,
      expiresAt: bindState.expiresAt,
      error: error || null,
      captured: Boolean(bindState.captured),
    };
  };

  const ensureConnection = async (): Promise<FeishuLongConnectionStartResult> => {
    const config = store.read();
    if (!config.appId || !config.appSecret) {
      return { ok: false, error: 'not_configured' };
    }
    if (longConnection.getStatus().running) {
      return { ok: true };
    }
    const started = await longConnection.start({
      appId: config.appId,
      appSecret: config.appSecret,
      onStatus: (status) => {
        if (bindState.active && status.state === 'error') {
          finishBind(status.lastError || 'long_connection_error');
        }
      },
      onMessage: (incoming) => {
        if (bindState.active) {
          captureBind(incoming);
          return;
        }
        if (typeof messageHandler === 'function') {
          void messageHandler(incoming);
        }
      },
      onCardAction: (data) => {
        if (typeof cardActionHandler === 'function') {
          void cardActionHandler(data);
        }
      },
    });
    return started;
  };

  const setPersistent = (enabled: boolean): void => {
    persistentEnabled = enabled === true;
    if (persistentEnabled) {
      void ensureConnection();
    } else if (!bindState.active) {
      stopConnection();
    }
  };

  const setMessageHandler = (handler?: FeishuMessageHandler | null): void => {
    messageHandler = typeof handler === 'function' ? handler : null;
  };

  const setCardActionHandler = (handler?: FeishuCardActionHandler | null): void => {
    cardActionHandler = typeof handler === 'function' ? handler : null;
  };

  const saveConfig = (patch: unknown = {}): FeishuConfig => {
    const current = store.read();
    const next: FeishuConfig = { ...current };
    const patchRecord = asRecord(patch) ?? {};

    if (typeof patchRecord.appId === 'string') next.appId = patchRecord.appId.trim();
    if (typeof patchRecord.appSecret === 'string' && patchRecord.appSecret.trim()) {
      next.appSecret = patchRecord.appSecret;
    } else if (patchRecord.clearAppSecret === true) {
      next.appSecret = '';
    }
    if (typeof patchRecord.notifyOnCompletion === 'boolean') next.notifyOnCompletion = patchRecord.notifyOnCompletion;
    if (typeof patchRecord.notifyOnError === 'boolean') next.notifyOnError = patchRecord.notifyOnError;

    const credentialsChanged = next.appId !== current.appId || next.appSecret !== current.appSecret;
    if (credentialsChanged) {
      next.receive = null;
    }

    const saved = store.write(next);
    if (credentialsChanged) {
      stopConnection();
      clearBindTimer();
      bindState = { active: false, startedAt: 0, expiresAt: 0, error: null, captured: false };
      if (typeof client.clearTokenCache === 'function') client.clearTokenCache();
      if (persistentEnabled) void ensureConnection();
    }
    return saved;
  };

  const resolveCredentials = (override: unknown): { appId: string; appSecret: string } => {
    const stored = store.read();
    const record = asRecord(override);
    return {
      appId: toTrimmed(record?.appId) || stored.appId,
      appSecret: toTrimmed(record?.appSecret) || stored.appSecret,
    };
  };

  const resolveReceive = (override: unknown): { receiveId: string; receiveIdType: FeishuReceiveIdType } | null => {
    const record = asRecord(override);
    if (record) {
      const receiveId = toTrimmed(record.receiveId);
      if (receiveId) {
        const receiveIdType: FeishuReceiveIdType = isFeishuReceiveIdType(record.receiveIdType)
          ? record.receiveIdType
          : 'chat_id';
        return { receiveId, receiveIdType };
      }
    }
    const stored = store.read().receive;
    return stored ? { receiveId: stored.receiveId, receiveIdType: stored.receiveIdType } : null;
  };

  const buildCard = (kind: FeishuCardKind, payload: FeishuNotificationPayload = {}): FeishuCard => buildSessionCard({
    kind,
    title: payload.title,
    body: payload.body,
    sessionName: payload.sessionName,
    projectName: payload.projectName,
    modelName: payload.modelName,
    actionUrl: payload.sessionId ? buildSessionUrl(payload.sessionId) : '',
    actionLabel: '打开会话',
  });

  const sendCard = async (
    receive: { appId: string; appSecret: string; receiveIdType: FeishuReceiveIdType; receiveId: string },
    card: FeishuCard,
  ): Promise<FeishuSendResult> => client.sendCard({
    appId: receive.appId,
    appSecret: receive.appSecret,
    receiveIdType: receive.receiveIdType,
    receiveId: receive.receiveId,
    card,
  });

  const test = async (override: unknown = {}): Promise<FeishuTestResult> => {
    const credentials = resolveCredentials(override);
    if (!credentials.appId || !credentials.appSecret) {
      return { ok: false, stage: 'token', error: 'missing_credentials' };
    }
    const tokenResult = await client.getTenantAccessToken(credentials);
    if (!tokenResult.ok) {
      return { ok: false, stage: 'token', error: tokenResult.error || 'token_failed' };
    }

    const receive = resolveReceive(asRecord(override)?.receive);
    if (!receive) {
      return { ok: true, stage: 'token', delivered: false, note: 'no_receive_bound' };
    }

    const card = buildSessionCard({ kind: 'test', title: '码多多飞书提醒测试' });
    const delivery = await sendCard({ ...credentials, ...receive }, card);
    if (!delivery.ok) {
      return { ok: false, stage: 'delivery', error: delivery.error || 'delivery_failed', tokenValid: true };
    }
    return { ok: true, stage: 'delivery', delivered: true, messageId: delivery.messageId };
  };

  const startBind = async ({ timeoutMs = DEFAULT_BIND_TIMEOUT_MS }: { timeoutMs?: number } = {}): Promise<FeishuStartBindResult> => {
    if (bindState.active) {
      return { ok: true, alreadyActive: true };
    }
    const config = store.read();
    if (!config.appId || !config.appSecret) {
      return { ok: false, error: 'not_configured' };
    }

    bindState = { active: true, startedAt: Date.now(), expiresAt: Date.now() + timeoutMs, error: null, captured: false };
    const started = await ensureConnection();
    if (!started.ok) {
      finishBind(started.error || 'long_connection_start_failed');
      return { ok: false, error: started.error || 'long_connection_start_failed' };
    }

    bindTimer = setTimeout(() => {
      if (bindState.active) {
        finishBind('bind_timeout');
      }
    }, timeoutMs);
    if (typeof bindTimer.unref === 'function') bindTimer.unref();

    return { ok: true, started: true, expiresAt: bindState.expiresAt };
  };

  const unbind = (): FeishuConfig => {
    clearBindTimer();
    bindState = { active: false, startedAt: 0, expiresAt: 0, error: null, captured: false };
    if (!persistentEnabled) stopConnection();
    return store.update((current) => ({ ...current, receive: null }));
  };

  const getStatus = (): FeishuRuntimeStatus => {
    const config = store.read();
    return {
      configured: Boolean(config.appId && config.appSecret),
      appId: config.appId,
      bound: Boolean(config.receive),
      receive: config.receive,
      notifyOnCompletion: config.notifyOnCompletion,
      notifyOnError: config.notifyOnError,
      deepLinkAvailable: Boolean(resolvePublicBaseUrl()),
      persistent: persistentEnabled,
      binding: {
        active: bindState.active,
        startedAt: bindState.startedAt || null,
        expiresAt: bindState.expiresAt || null,
        error: bindState.error,
        captured: bindState.captured,
      },
      longConnection: longConnection.getStatus(),
    };
  };

  const isEnabledFor = (kind: FeishuCardKind): boolean => {
    const config = store.read();
    const enabled = kind === 'error' ? config.notifyOnError : config.notifyOnCompletion;
    return Boolean(enabled && config.appId && config.appSecret && config.receive);
  };

  const sendNotification = async (
    kind: FeishuCardKind,
    payload: FeishuNotificationPayload = {},
  ): Promise<FeishuNotificationResult> => {
    const config = store.read();
    const enabled = kind === 'error' ? config.notifyOnError : config.notifyOnCompletion;
    if (!enabled) return { skipped: true, reason: 'disabled' };
    if (!config.appId || !config.appSecret || !config.receive) {
      return { skipped: true, reason: 'not_configured' };
    }

    const card = buildCard(kind, payload);
    const result = await sendCard(
      {
        appId: config.appId,
        appSecret: config.appSecret,
        receiveIdType: config.receive.receiveIdType,
        receiveId: config.receive.receiveId,
      },
      card,
    );
    if (!result.ok) {
      logger.warn?.(`[feishu] ${kind} notification failed:`, result.error);
    }
    return result;
  };

  const sendCompletion = (payload: FeishuNotificationPayload = {}): Promise<FeishuNotificationResult> =>
    sendNotification('completion', payload);
  const sendError = (payload: FeishuNotificationPayload = {}): Promise<FeishuNotificationResult> =>
    sendNotification('error', payload);
  const shouldSendCompletion = (): boolean => isEnabledFor('completion');
  const shouldSendError = (): boolean => isEnabledFor('error');

  const shutdown = (): void => {
    clearBindTimer();
    persistentEnabled = false;
    stopConnection();
  };

  const reconnect = (): Promise<FeishuLongConnectionStartResult> => {
    const config = store.read();
    if (!config.appId || !config.appSecret) {
      return Promise.resolve({ ok: false, error: 'not_configured' });
    }
    if (!persistentEnabled && !bindState.active) {
      return Promise.resolve({ ok: false, error: 'connection_disabled' });
    }
    if (!longConnection.getStatus().running) return ensureConnection();
    return longConnection.restart('manual');
  };

  return {
    getConfig,
    saveConfig,
    test,
    startBind,
    unbind,
    getStatus,
    buildSessionUrl,
    sendCompletion,
    sendError,
    shouldSendCompletion,
    shouldSendError,
    setPersistent,
    setMessageHandler,
    setCardActionHandler,
    ensureConnection,
    reconnect,
    shutdown,
  };
};
