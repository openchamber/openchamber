declare const acquireVsCodeApi: () => {
  postMessage: (message: unknown) => void;
  getState: () => unknown;
  setState: (state: unknown) => void;
};

interface VSCodeAPI {
  postMessage: (message: unknown) => void;
}

let vscodeApi: VSCodeAPI | null = null;
let noopWarned = false;

const noopVSCodeApi: VSCodeAPI = {
  postMessage: (message) => {
    if (!noopWarned) {
      noopWarned = true;
      console.warn('[openchamber] VS Code API unavailable; dropping postMessage', message);
    }
  },
};

function getVSCodeAPI(): VSCodeAPI {
  if (!vscodeApi) {
    const acquired = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : undefined;
    vscodeApi = acquired ?? noopVSCodeApi;
    vscodeApi.postMessage({ type: 'webview:ready' });
  }
  return vscodeApi;
}

interface BridgeRequest {
  id: string;
  type: string;
  payload?: unknown;
}

interface BridgeResponse {
  id: string;
  type: string;
  success: boolean;
  data?: unknown;
  error?: string;
  code?: string;
  status?: number;
  directory?: string;
  activation?: boolean;
}

export class BridgeRequestError extends Error {
  readonly code: string | undefined;
  readonly status: number | undefined;
  readonly directory: string | undefined;
  readonly activation: boolean;

  constructor(message: string, code: string | undefined, status?: number, directory?: string, activation = false) {
    super(message);
    this.name = 'BridgeRequestError';
    this.code = code;
    this.status = status !== undefined && Number.isInteger(status) && status >= 400 && status <= 599 ? status : undefined;
    this.directory = directory || undefined;
    this.activation = activation;
  }
}

interface BridgeErrorBody {
  error: string;
  code?: string;
  directory?: string;
  activation?: boolean;
}

export function bridgeRequestErrorResponse(error: BridgeRequestError): Response {
  const body: BridgeErrorBody = { error: error.message };
  if (error.code) body.code = error.code;
  if (error.directory) body.directory = error.directory;
  if (error.activation) body.activation = true;
  return new Response(JSON.stringify(body), {
    status: error.status ?? 500,
    headers: { 'Content-Type': 'application/json' },
  });
}

const pendingRequests = new Map<string, {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timeout?: ReturnType<typeof setTimeout>;
  onAbort?: () => void;
}>();

let requestIdCounter = 0;

const hostListeners = new Set<(event: MessageEvent) => void>();

export function onHostMessage(listener: (event: MessageEvent) => void): () => void {
  hostListeners.add(listener);
  return () => hostListeners.delete(listener);
}

window.addEventListener('message', (event: MessageEvent) => {
  const source = event.source;
  if (!source || event.origin !== window.location.origin || event.origin === 'null') return;
  if (source !== window && !Array.prototype.includes.call(source, window)) return;
  for (const listener of hostListeners) listener(event);
});

onHostMessage((event: MessageEvent<BridgeResponse>) => {
  const response = event.data;
  if (!response || typeof response.id !== 'string') return;

  const messageId = (response as BridgeResponse & { _msgId?: unknown })._msgId;
  if (typeof messageId === 'string' && messageId.length > 0) {
    getVSCodeAPI().postMessage({ type: 'bridge:ack', _msgId: messageId });
  }

  const pending = pendingRequests.get(response.id);
  if (pending) {
    pendingRequests.delete(response.id);
    if (pending.timeout) {
      clearTimeout(pending.timeout);
    }
    if (pending.onAbort) {
      pending.onAbort();
    }
    if (response.success) {
      pending.resolve(response.data);
    } else {
      pending.reject(new BridgeRequestError(
        response.error || 'Unknown error',
        response.code,
        response.status,
        response.directory,
        response.activation,
      ));
    }
  }
});

export function sendBridgeMessage<T = unknown>(type: string, payload?: unknown): Promise<T> {
  return sendBridgeMessageWithOptions<T>(type, payload);
}

export function postBridgeNotification<Payload extends object>(type: string, payload: Payload): void {
  getVSCodeAPI().postMessage({ type, payload });
}

export function sendBridgeMessageWithOptions<T = unknown>(
  type: string,
  payload?: unknown,
  options?: { timeoutMs?: number; signal?: AbortSignal; onAbort?: (id: string) => void }
): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = `req_${++requestIdCounter}_${Date.now()}`;
    const request: BridgeRequest = { id, type, payload };

    const pending: {
      resolve: (value: unknown) => void;
      reject: (reason: Error) => void;
      timeout?: ReturnType<typeof setTimeout>;
      onAbort?: () => void;
    } = {
      resolve: resolve as (value: unknown) => void,
      reject,
    };

    if (options?.signal) {
      const abort = () => {
        if (!pendingRequests.has(id)) return;
        pendingRequests.delete(id);
        if (pending.timeout) {
          clearTimeout(pending.timeout);
        }
        options.onAbort?.(id);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      if (options.signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      options.signal.addEventListener('abort', abort, { once: true });
      pending.onAbort = () => options.signal?.removeEventListener('abort', abort);
    }

    pendingRequests.set(id, pending);

    const timeoutMs = typeof options?.timeoutMs === 'number' ? options.timeoutMs : 30000;
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      pending.timeout = setTimeout(() => {
        if (pendingRequests.has(id)) {
          pendingRequests.delete(id);
          if (pending.onAbort) {
            pending.onAbort();
          }
          reject(new Error(`Request ${type} timed out`));
        }
      }, timeoutMs);
    }

    getVSCodeAPI().postMessage(request);
  });
}

export type ProxiedApiResponse = {
  status: number;
  headers: Record<string, string>;
  bodyBase64?: string;
  bodyText?: string;
};

export async function proxyApiRequest(options: {
  method: string;
  path: string;
  headers?: Record<string, string>;
  bodyBase64?: string;
  signal?: AbortSignal;
}): Promise<ProxiedApiResponse> {
  const { signal, ...payload } = options;
  return sendBridgeMessageWithOptions<ProxiedApiResponse>('api:proxy', payload, {
    timeoutMs: 0,
    signal,
    onAbort: (requestID) => getVSCodeAPI().postMessage({ id: `abort_${requestID}`, type: 'api:proxy:abort', payload: { requestID } }),
  });
}

export async function proxySessionMessageRequest(options: {
  path: string;
  headers?: Record<string, string>;
  bodyText: string;
  signal?: AbortSignal;
}): Promise<ProxiedApiResponse> {
  const { signal, ...payload } = options;
  return sendBridgeMessageWithOptions<ProxiedApiResponse>('api:session:message', payload, {
    timeoutMs: 0,
    signal,
    onAbort: (requestID) => getVSCodeAPI().postMessage({ id: `abort_${requestID}`, type: 'api:proxy:abort', payload: { requestID } }),
  });
}

export async function searchFilesRequest<T>(
  payload: { directory: string; query: string; limit?: number; includeHidden: boolean; respectGitignore: boolean },
  signal?: AbortSignal,
): Promise<T> {
  return sendBridgeMessageWithOptions<T>('api:fs:search', payload, {
    signal,
    onAbort: (requestID) => getVSCodeAPI().postMessage({ id: `abort_${requestID}`, type: 'api:fs:search:abort', payload: { requestID } }),
  });
}

export type ProxiedSseStartResponse = {
  status: number;
  headers: Record<string, string>;
  streamId: string | null;
  error?: string;
};

export async function startSseProxy(options: {
  path: string;
  headers?: Record<string, string>;
  streamId?: string;
}): Promise<ProxiedSseStartResponse> {
  return sendBridgeMessage<ProxiedSseStartResponse>('api:sse:start', options);
}

export async function stopSseProxy(options: { streamId: string }): Promise<{ stopped: boolean }> {
  return sendBridgeMessage<{ stopped: boolean }>('api:sse:stop', options);
}

export async function executeVSCodeCommand(command: string, args?: unknown[]): Promise<{ result?: unknown }> {
  return sendBridgeMessage<{ result?: unknown }>('vscode:command', { command, args });
}

export async function openVSCodeExternalUrl(url: string): Promise<void> {
  await sendBridgeMessageWithOptions('vscode:openExternalUrl', { url }, { timeoutMs: 0 });
}

type CommandHandler = (payload: unknown) => void;
const commandHandlers = new Map<string, CommandHandler>();

export function onCommand(command: string, handler: CommandHandler): () => void {
  commandHandlers.set(command, handler);
  return () => commandHandlers.delete(command);
}

onHostMessage((event: MessageEvent) => {
  const message = event.data;
  if (message?.type === 'command' && message.command) {
    const handler = commandHandlers.get(message.command);
    if (handler) {
      handler(message.payload);
    }
  }
});

type ThemeChangePayload =
  | 'light'
  | 'dark'
  | {
      kind?: 'light' | 'dark' | 'high-contrast';
      shikiThemes?: { light?: Record<string, unknown>; dark?: Record<string, unknown> } | null;
    };
type ThemeChangeHandler = (theme: ThemeChangePayload) => void;
let themeChangeHandler: ThemeChangeHandler | null = null;

export function onThemeChange(handler: ThemeChangeHandler): () => void {
  themeChangeHandler = handler;
  return () => { themeChangeHandler = null; };
}

onHostMessage((event: MessageEvent) => {
  const message = event.data;
  if (message?.type === 'themeChange' && themeChangeHandler) {
    themeChangeHandler(message.theme);
  }
});
