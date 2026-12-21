
import { sanitizeRuntimeRequestHeaders } from './runtime-request-headers.mjs';

export const windowCredentials = (config, defaults) => {
  const inherit = !config?.relayHostId && !config?.explicitRuntime
    && (config?.apiBaseUrl === undefined || config.apiBaseUrl === defaults.apiBaseUrl);
  const token = inherit && config?.clientToken === undefined ? defaults.clientToken : config?.clientToken;
  return {
    clientToken: typeof token === 'string' ? token : '',
    requestHeaders: sanitizeRuntimeRequestHeaders(config?.requestHeaders ?? (inherit ? defaults.requestHeaders : {})),
  };
};

export const RUNTIME_CONFIG_SCRIPT_PATHNAME = '/__runtime-config.js';
const PACKAGED_UI_ORIGIN = 'openchamber-ui://app';

export const RUNTIME_CONFIG_SCRIPT = `(function(){
  var read = window.__OPENCHAMBER_READ_RUNTIME_CONFIG__;
  var c = read && read();
  if (!c) return;
  window.__OPENCHAMBER_WINDOW_RUNTIME__ = c;
  if (window.__OPENCHAMBER_LOCAL_ORIGIN__ === undefined) window.__OPENCHAMBER_LOCAL_ORIGIN__ = c.localOrigin;
  if (window.__OPENCHAMBER_API_BASE_URL__ === undefined) window.__OPENCHAMBER_API_BASE_URL__ = c.apiBaseUrl;
  if (window.__OPENCHAMBER_CLIENT_TOKEN__ === undefined && c.clientToken) window.__OPENCHAMBER_CLIENT_TOKEN__ = c.clientToken;
  if (window.__OPENCHAMBER_RUNTIME_HEADERS__ === undefined && c.requestHeaders && Object.keys(c.requestHeaders).length > 0) window.__OPENCHAMBER_RUNTIME_HEADERS__ = c.requestHeaders;
  if (window.__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__ === undefined && c.bootOutcome) window.__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__ = c.bootOutcome;
  window.__OPENCHAMBER_LOCAL_SERVER_STARTED__ = c.localServerStarted === true;
  window.__OPENCHAMBER_SERVER_SERVICE__ = c.serverService === true;
}())`;

export const injectRuntimeConfig = (html, { pending }) => {
  if (pending) {
    const tag = `<script src="${RUNTIME_CONFIG_SCRIPT_PATHNAME}"></script>`;
    return html.includes('</body>') ? html.replace('</body>', `${tag}</body>`) : `${html}${tag}`;
  }
  const tag = `<script>${RUNTIME_CONFIG_SCRIPT}</script>`;
  if (html.includes('<head>')) return html.replace('<head>', `<head>${tag}`);
  if (html.includes('</head>')) return html.replace('</head>', `${tag}</head>`);
  return `${tag}${html}`;
};

export const createRuntimeConfigGate = () => {
  let held = null;
  let release = null;
  return {
    hold() {
      if (held) return;
      held = new Promise((resolve) => {
        release = resolve;
      });
    },
    release() {
      release?.();
      held = null;
      release = null;
    },
    isHeld: () => held !== null,
    whenReleased: () => held ?? Promise.resolve(),
  };
};

const toOrigin = (value) => {
  if (!value) return '';
  try {
    return new URL(String(value)).origin;
  } catch {
    return '';
  }
};

export const isRuntimeConfigFrame = (frame, allowedOrigins = []) => {
  try {
    if (!frame || frame.parent !== null) return false;
    if (frame.origin === PACKAGED_UI_ORIGIN) return true;
    if (!frame.origin || frame.origin === 'null') return false;
    return allowedOrigins.some((candidate) => {
      const origin = toOrigin(candidate);
      return Boolean(origin) && origin === frame.origin;
    });
  } catch {
    return false;
  }
};

export const readPackagedWindowRuntimeConfig = (frame, senderWindow, state, isServerServiceEnabled, windowConfig = senderWindow?.__ocRuntimeConfig) => {
  if (!isRuntimeConfigFrame(frame, [state?.localUiUrl, state?.localOrigin, state?.sidecarUrl])) return null;
  const relayHostId = windowConfig?.relayHostId || '';
  const localOrigins = [state.localOrigin, state.sidecarUrl].map(toOrigin);
  const devProxyPage = frame.origin !== PACKAGED_UI_ORIGIN && !localOrigins.includes(frame.origin);
  const apiBaseUrl = devProxyPage && windowConfig?.apiBaseUrl === ''
    ? ''
    : windowConfig?.apiBaseUrl || state.apiBaseUrl || state.sidecarUrl || '';
  const withoutEndpoint = Boolean(relayHostId)
    || (devProxyPage && (!apiBaseUrl || localOrigins.includes(toOrigin(apiBaseUrl))));
  return {
    localOrigin: state.localOrigin || state.sidecarUrl || '',
    apiBaseUrl: withoutEndpoint ? '' : apiBaseUrl,
    localServerStarted: Boolean(state.sidecarUrl),
    clientToken: withoutEndpoint ? '' : (windowConfig ? windowConfig.clientToken || '' : state.clientToken || ''),
    requestHeaders: withoutEndpoint ? {} : sanitizeRuntimeRequestHeaders(windowConfig?.requestHeaders || {}),
    runtimeKey: windowConfig?.runtimeKey || '',
    explicitRuntime: windowConfig?.explicitRuntime === true,
    relayHostId,
    bootOutcome: !state.startupResolved && senderWindow === state.mainWindow ? state.bootOutcome ?? null : null,
    serverService: isServerServiceEnabled(),
  };
};
