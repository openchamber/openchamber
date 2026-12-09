export interface FeishuLogger {
  warn?: (...args: unknown[]) => void;
  info?: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
}

export type FeishuConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface FeishuLongConnectionStatusEvent {
  state: FeishuConnectionState;
  lastError: string | null;
}

export interface FeishuLongConnectionStatus extends FeishuLongConnectionStatusEvent {
  running: boolean;
  reconnectingSince: number | null;
  lastConnectedAt: number | null;
}

export interface FeishuIncomingMessage {
  eventId: string;
  openId: string;
  userId: string;
  senderType: string;
  chatId: string;
  chatType: string;
  messageId: string;
  text: string;
}

export interface FeishuLongConnectionStartOptions {
  appId: string;
  appSecret: string;
  onMessage?: (message: FeishuIncomingMessage) => void | Promise<void>;
  onCardAction?: (data: unknown) => void | Promise<void>;
  onStatus?: (status: FeishuLongConnectionStatusEvent) => void;
}

export type FeishuLongConnectionStartResult =
  | { ok: true; alreadyRunning?: boolean }
  | { ok: false; error: string };

export interface FeishuLongConnection {
  start: (options: FeishuLongConnectionStartOptions) => Promise<FeishuLongConnectionStartResult>;
  stop: () => void;
  restart: (reason?: string) => Promise<FeishuLongConnectionStartResult>;
  getStatus: () => FeishuLongConnectionStatus;
}

/**
 * The subset of `@larksuiteoapi/node-sdk` this module actually uses. Keeping the
 * real SDK types here (instead of a hand-written shape) means `loadSdk` can stay
 * injectable without losing the SDK's own signatures.
 */
type FeishuSdk = Pick<
  typeof import('@larksuiteoapi/node-sdk'),
  'WSClient' | 'EventDispatcher' | 'Domain' | 'LoggerLevel'
>;

type FeishuSdkClient = InstanceType<FeishuSdk['WSClient']>;

export interface FeishuLongConnectionOptions {
  logger?: FeishuLogger;
  loadSdk?: () => Promise<FeishuSdk>;
}

const RECONNECT_WATCHDOG_MS = 120000;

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

const parseMessageContent = (raw: unknown): unknown => {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const flattenRow = (row: unknown): unknown[] => (Array.isArray(row) ? row : [row]);

const extractText = (content: unknown): string => {
  const parsed = asRecord(parseMessageContent(content));
  if (!parsed) return '';
  if (typeof parsed.text === 'string') return parsed.text;
  const rows: unknown[] = Array.isArray(parsed.content) ? parsed.content : [];
  if (rows.length > 0) {
    return rows
      .flatMap(flattenRow)
      .map((node) => {
        const nodeRecord = asRecord(node);
        return nodeRecord && typeof nodeRecord.text === 'string' ? nodeRecord.text : '';
      })
      .filter(Boolean)
      .join(' ');
  }
  return '';
};

const normalizeIncoming = (data: unknown): FeishuIncomingMessage | null => {
  const root = asRecord(data);
  const event = root && root.message ? root : asRecord(root?.event);
  if (!event) return null;
  const message = asRecord(event.message) ?? {};
  const sender = asRecord(event.sender) ?? {};
  const senderId = asRecord(sender.sender_id) ?? {};
  const eventId = readString(root, 'event_id') || readString(event, 'event_id');
  return {
    eventId,
    openId: readString(senderId, 'open_id'),
    userId: readString(senderId, 'user_id'),
    senderType: readString(sender, 'sender_type'),
    chatId: readString(message, 'chat_id'),
    chatType: readString(message, 'chat_type'),
    messageId: readString(message, 'message_id'),
    text: extractText(message.content),
  };
};

// Thin wrapper around the Feishu/Lark long-connection WebSocket client. Only
// used for bounded identity discovery: start -> wait for an inbound user
// message -> capture open_id/chat_id -> stop. It is not kept running.
export const createFeishuLongConnection = ({
  logger = console,
  // Injected by tests so the optional Lark SDK does not need to be installed.
  loadSdk = () => import('@larksuiteoapi/node-sdk'),
}: FeishuLongConnectionOptions = {}): FeishuLongConnection => {
  let client: FeishuSdkClient | null = null;
  let state: FeishuConnectionState = 'idle';
  let lastError: string | null = null;
  let statusListener: ((status: FeishuLongConnectionStatusEvent) => void) | null = null;
  let lastStartOptions: FeishuLongConnectionStartOptions | null = null;
  let reconnectingSince: number | null = null;
  let lastConnectedAt: number | null = null;
  let reconnectWatchdog: ReturnType<typeof setTimeout> | null = null;
  let restartPromise: Promise<FeishuLongConnectionStartResult> | null = null;
  let startPromise: Promise<FeishuLongConnectionStartResult> | null = null;
  // Bumped by stop(). A start that is still awaiting the SDK or the socket when
  // that happens is stale: it must not create a client, keep the socket it
  // already opened, or publish state over the connection that replaced it.
  let generation = 0;

  const setState = (next: FeishuConnectionState, error: string | null = null): void => {
    state = next;
    lastError = error;
    if (next === 'connected') {
      lastConnectedAt = Date.now();
      reconnectingSince = null;
      if (reconnectWatchdog) {
        clearTimeout(reconnectWatchdog);
        reconnectWatchdog = null;
      }
    } else if (next === 'reconnecting') {
      reconnectingSince ??= Date.now();
      if (!reconnectWatchdog) {
        reconnectWatchdog = setTimeout(() => {
          reconnectWatchdog = null;
          if (state === 'reconnecting') void restart('reconnect_watchdog');
        }, RECONNECT_WATCHDOG_MS);
        if (typeof reconnectWatchdog.unref === 'function') reconnectWatchdog.unref();
      }
    }
    if (typeof statusListener === 'function') {
      try {
        statusListener({ state, lastError });
      } catch (listenerError) {
        logger.warn?.('[feishu] status listener failed:', messageOf(listenerError) || listenerError);
      }
    }
  };

  const stop = (): void => {
    // Invalidate any start still in flight and drop its single-flight guard, so
    // the next start() runs instead of joining the run we are tearing down.
    generation += 1;
    startPromise = null;
    if (reconnectWatchdog) {
      clearTimeout(reconnectWatchdog);
      reconnectWatchdog = null;
    }
    reconnectingSince = null;
    if (client) {
      try {
        client.close({ force: true });
      } catch (error) {
        logger.warn?.('[feishu] failed to close long connection:', messageOf(error) || error);
      }
      client = null;
    }
    statusListener = null;
    if (state !== 'idle') setState('idle', null);
  };

  const runStart = async (
    { appId, appSecret, onMessage, onCardAction }: FeishuLongConnectionStartOptions,
    runId: number,
  ): Promise<FeishuLongConnectionStartResult> => {
    const isStale = () => runId !== generation;
    const publish = <Args extends unknown[]>(update: (...args: Args) => void) => (...args: Args): void => {
      if (isStale()) return;
      update(...args);
    };

    let sdk: FeishuSdk;
    try {
      sdk = await loadSdk();
    } catch (error) {
      logger.warn?.('[feishu] long-connection SDK unavailable:', messageOf(error) || error);
      if (!isStale()) setState('error', 'feishu_sdk_unavailable');
      return { ok: false, error: 'feishu_sdk_unavailable' };
    }

    if (isStale()) return { ok: false, error: 'superseded' };

    const { WSClient, EventDispatcher, Domain, LoggerLevel } = sdk;
    const loggerLevel = LoggerLevel?.warn ?? 2;
    const domain = Domain?.Feishu;

    const dispatcher = new EventDispatcher({ loggerLevel });
    dispatcher.register({
      'im.message.receive_v1': async (data) => {
        const incoming = normalizeIncoming(data);
        if (!incoming || incoming.senderType === 'bot' || !incoming.openId || !incoming.chatId) {
          return;
        }
        if (typeof onMessage === 'function') {
          try {
            await onMessage(incoming);
          } catch (error) {
            logger.warn?.('[feishu] message handler failed:', messageOf(error) || error);
          }
        }
      },
      'card.action.trigger': async (data: unknown) => {
        if (typeof onCardAction === 'function') {
          try {
            await onCardAction(data);
          } catch (error) {
            logger.warn?.('[feishu] card action handler failed:', messageOf(error) || error);
          }
        }
      },
    });

    const nextClient = new WSClient({
      appId,
      appSecret,
      domain,
      loggerLevel,
      autoReconnect: true,
      onReady: publish(() => setState('connected', null)),
      onError: publish((error: unknown) => setState('error', messageOf(error) || 'long_connection_error')),
      onReconnecting: publish(() => setState('reconnecting', null)),
      onReconnected: publish(() => setState('connected', null)),
    });
    client = nextClient;

    try {
      await nextClient.start({ eventDispatcher: dispatcher });
    } catch (error) {
      if (isStale()) return { ok: false, error: 'superseded' };
      setState('error', messageOf(error) || 'long_connection_start_failed');
      return { ok: false, error: messageOf(error) || 'long_connection_start_failed' };
    }

    if (isStale()) {
      // stop()/restart() ran while this socket was coming up. Close it here so
      // it cannot keep delivering duplicate message/card events.
      try {
        nextClient.close({ force: true });
      } catch (error) {
        logger.warn?.('[feishu] failed to close superseded long connection:', messageOf(error) || error);
      }
      if (client === nextClient) client = null;
      return { ok: false, error: 'superseded' };
    }

    return { ok: true };
  };

  const start = (options: FeishuLongConnectionStartOptions): Promise<FeishuLongConnectionStartResult> => {
    const { onStatus } = options;

    // Single flight. The SDK import and the socket handshake both await, so
    // without this guard a second caller (restart included) would open a second
    // WSClient whose callbacks nobody owns.
    if (startPromise) {
      if (typeof onStatus === 'function') statusListener = onStatus;
      return startPromise;
    }

    if (state === 'connecting' || state === 'connected' || state === 'reconnecting') {
      statusListener = typeof onStatus === 'function' ? onStatus : null;
      return Promise.resolve({ ok: true, alreadyRunning: true });
    }

    stop();
    lastStartOptions = { ...options };
    statusListener = typeof onStatus === 'function' ? onStatus : null;
    setState('connecting');

    const runId = generation;
    const tracked = runStart(options, runId).finally(() => {
      if (startPromise === tracked) startPromise = null;
    });
    startPromise = tracked;
    return tracked;
  };

  const restart = async (reason = 'manual'): Promise<FeishuLongConnectionStartResult> => {
    if (restartPromise) return restartPromise;
    if (!lastStartOptions) return { ok: false, error: 'not_started' };

    const options = lastStartOptions;
    restartPromise = (async (): Promise<FeishuLongConnectionStartResult> => {
      logger.info?.(`[feishu] restarting long connection (${reason})`);
      // stop() invalidates a start that is still awaiting the SDK/socket: that
      // run closes its own client and stays silent, so this one owns the state.
      stop();
      return start(options);
    })().finally(() => {
      restartPromise = null;
    });
    return restartPromise;
  };

  const getStatus = (): FeishuLongConnectionStatus => ({
    state,
    lastError,
    running: state === 'connecting' || state === 'connected' || state === 'reconnecting',
    reconnectingSince,
    lastConnectedAt,
  });

  return { start, stop, restart, getStatus };
};
