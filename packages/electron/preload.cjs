const { contextBridge, ipcRenderer, webUtils } = require('electron');

const eventListeners = new Map();

const readArgValue = (name) => {
  const prefix = `${name}=`;
  const entry = process.argv.find((value) => typeof value === 'string' && value.startsWith(prefix));
  if (!entry) {
    return '';
  }
  return entry.slice(prefix.length);
};

const localOrigin = readArgValue('--openchamber-local-origin');
const devUiOrigin = readArgValue('--openchamber-dev-ui-origin');
const apiBaseUrl = readArgValue('--openchamber-api-base-url');
const clientToken = readArgValue('--openchamber-client-token');
const runtimeHeadersRaw = readArgValue('--openchamber-runtime-headers');
const homeDirectory = readArgValue('--openchamber-home');
const macosMajorRaw = readArgValue('--openchamber-macos-major');
const macosMajor = Number.parseInt(macosMajorRaw, 10);
const trayEnabled = process.platform !== 'darwin' || readArgValue('--openchamber-tray-enabled') !== '0';
const nativeFrame = readArgValue('--openchamber-native-frame') === '1';
const transparentWindow = readArgValue('--openchamber-transparent-window') === '1';

const currentOrigin = (() => {
  try {
    return typeof location !== 'undefined' ? location.origin : '';
  } catch {
    return '';
  }
})();
const isLocalPage = currentOrigin !== 'null'
  && (currentOrigin === 'openchamber-ui://app'
  || (localOrigin && currentOrigin === localOrigin)
  || (devUiOrigin && currentOrigin === devUiOrigin));

if (localOrigin) {
  contextBridge.exposeInMainWorld('__OPENCHAMBER_LOCAL_ORIGIN__', localOrigin);
}

if (apiBaseUrl) {
  contextBridge.exposeInMainWorld('__OPENCHAMBER_API_BASE_URL__', apiBaseUrl);
}

if (clientToken && isLocalPage) {
  contextBridge.exposeInMainWorld('__OPENCHAMBER_CLIENT_TOKEN__', clientToken);
}

if (isLocalPage) {
  contextBridge.exposeInMainWorld('__OPENCHAMBER_READ_RUNTIME_CONFIG__', () => ipcRenderer.sendSync('openchamber:read-runtime-config'));
}

if (currentOrigin === 'openchamber-ui://app') {
  contextBridge.exposeInMainWorld('__OPENCHAMBER_TAKE_BOOT_SESSION_STATUS__', () => ipcRenderer.sendSync('openchamber:take-boot-session-status'));
  contextBridge.exposeInMainWorld('__OPENCHAMBER_STARTUP_CONTENT_READY__', () => ipcRenderer.send('openchamber:startup-content-ready'));
}

const relayHostId = readArgValue('--openchamber-relay-host-id');
const runtimeKey = readArgValue('--openchamber-runtime-key');
if (runtimeKey) contextBridge.exposeInMainWorld('__OPENCHAMBER_RUNTIME_KEY__', runtimeKey);
if (relayHostId && isLocalPage) {
  contextBridge.exposeInMainWorld('__OPENCHAMBER_RELAY_HOST_ID__', relayHostId);
}

if (readArgValue('--openchamber-explicit-runtime') === '1') {
  contextBridge.exposeInMainWorld('__OPENCHAMBER_EXPLICIT_RUNTIME__', true);
}

if (runtimeHeadersRaw && isLocalPage) {
  try {
    const runtimeHeaders = JSON.parse(runtimeHeadersRaw);
    if (runtimeHeaders && typeof runtimeHeaders === 'object' && Object.keys(runtimeHeaders).length > 0) {
      contextBridge.exposeInMainWorld('__OPENCHAMBER_RUNTIME_HEADERS__', runtimeHeaders);
    }
  } catch {
  }
}

if (isLocalPage && homeDirectory) {
  contextBridge.exposeInMainWorld('__OPENCHAMBER_HOME__', homeDirectory);
}

if (Number.isFinite(macosMajor) && macosMajor > 0) {
  contextBridge.exposeInMainWorld('__OPENCHAMBER_MACOS_MAJOR__', macosMajor);
}

const acrylicWorkspace = process.platform === 'win32' && readArgValue('--openchamber-acrylic') === '1';
const initialTransparency = readArgValue('--openchamber-window-transparency');
const transparencyChannel = 'openchamber:window-transparency';
let transparentWorkspace = initialTransparency !== '0';
const hasBackdrop = process.isMainFrame && !!initialTransparency && location.protocol !== 'data:' && location.pathname !== '/__splash';
if (hasBackdrop) {
  const apply = (enabled) => {
    if (typeof enabled !== 'boolean' || transparentWorkspace === enabled) return;
    transparentWorkspace = enabled;
    window.dispatchEvent(new Event(transparencyChannel));
  };
  ipcRenderer.on(transparencyChannel, (_, enabled) => apply(enabled));
  // Launch arguments survive reloads, including changes made in another window.
  ipcRenderer.invoke(transparencyChannel).then(apply).catch(() => {});
}
contextBridge.exposeInMainWorld('__OPENCHAMBER_ELECTRON__', {
  runtime: 'electron',
  arch: process.arch,
  trayEnabled,
  nativeFrame,
  transparentWindow,
  acrylic: acrylicWorkspace,
  ...(hasBackdrop && { windowTransparency: () => transparentWorkspace }),
  ...(hasBackdrop && isLocalPage && { setWindowTransparency: enabled => ipcRenderer.invoke(transparencyChannel, enabled) }),
});

contextBridge.exposeInMainWorld('__OPENCHAMBER_PLATFORM__', process.platform);

if ((process.platform === 'darwin' || acrylicWorkspace) && process.isMainFrame && isLocalPage) {
  window.addEventListener('DOMContentLoaded', () => {
    const root = document.documentElement;
    const reduced = matchMedia('(prefers-reduced-transparency: reduce)');
    const selector = acrylicWorkspace ? '.oc-chat-frame' : '.oc-chat-frame, [data-context-zone] > [data-zone-card]';
    let active = false;
    let timer;
    let cards = [];
    let sidebarScrolling = false;
    let scrollTarget;
    const send = layout => ipcRenderer.send('openchamber:backdrop-layout', layout);
    const measure = () => {
      if (sidebarScrolling || reduced.matches || !root.classList.contains('oc-glass-workspace') ||
          (acrylicWorkspace && matchMedia('(forced-colors: active)').matches)) return;
      const layout = [innerWidth, innerHeight];
      for (const card of cards) {
        if (!card.isConnected || card.parentElement.dataset.contextPanelOpen === 'false') continue;
        const style = getComputedStyle(card);
        if (style.opacity !== '1' || style.visibility !== 'visible' ||
            !/^rgb\([^)]+\)$/.test(style.backgroundColor)) continue;
        const rect = card.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const radius = Math.max(...[style.borderTopLeftRadius, style.borderTopRightRadius,
          style.borderBottomLeftRadius, style.borderBottomRightRadius].map(value => parseFloat(value)));
        layout.push(rect.left, rect.top, rect.right, rect.bottom, radius);
      }
      if (layout.length > 2) {
        active = true;
        send(layout);
      }
    };
    const changed = () => {
      if (active) send(null);
      active = false;
      clearTimeout(timer);
      timer = setTimeout(measure, 100);
    };
    const sizes = new ResizeObserver(changed);
    const slots = new MutationObserver(changed);
    const watchOtherSurface = () => {
      scrollTarget?.removeEventListener('scroll', switchSurface, true);
      scrollTarget = sidebarScrolling ? cards[0] : document.querySelector('[data-left-sidebar]');
      scrollTarget?.addEventListener('scroll', switchSurface, { capture: true, passive: true, once: true });
    };
    function switchSurface() {
      sidebarScrolling = !sidebarScrolling;
      watchOtherSurface();
      changed();
    }
    const bind = () => {
      sizes.disconnect();
      slots.disconnect();
      structure.disconnect();
      cards = [];
      if (root.classList.contains('oc-glass-workspace') && !reduced.matches) {
        const workspace = document.querySelector('.oc-workspace');
        if (workspace) {
          cards = [...workspace.querySelectorAll(selector)];
          for (const card of cards) {
            sizes.observe(card);
            sizes.observe(card.parentElement);
            slots.observe(card.parentElement, { attributes: true, attributeFilter: ['data-context-panel-open'] });
            for (let node = card.parentElement; node && node !== workspace; node = node.parentElement) {
              structure.observe(node, { childList: true });
            }
          }
          structure.observe(workspace, { childList: true });
        }
      }
      if (acrylicWorkspace) watchOtherSurface();
      changed();
    };
    const structure = new MutationObserver(bind);
    new MutationObserver(bind).observe(root, { attributes: true, attributeFilter: ['class', 'dir', 'data-theme'] });
    const cardFade = event => {
      if (event.propertyName === 'opacity' && cards.includes(event.target)) changed();
    };
    for (const event of ['transitionrun', 'transitionend', 'transitioncancel']) {
      document.addEventListener(event, cardFade, true);
    }
    reduced.addEventListener('change', bind);
    if (acrylicWorkspace) matchMedia('(forced-colors: active)').addEventListener('change', bind);
    window.addEventListener('resize', changed);
    bind();
  }, { once: true });
}

const isStartupSplash = (() => {
  try {
    return location.protocol === 'data:' || location.pathname === '/__splash';
  } catch {
    return false;
  }
})();
if (!isStartupSplash && ipcRenderer.sendSync('openchamber:take-safe-start') === true) {
  contextBridge.exposeInMainWorld('__OPENCHAMBER_SAFE_START__', true);
}


const addListener = (event, handler) => {
  const listeners = eventListeners.get(event) || new Set();
  listeners.add(handler);
  eventListeners.set(event, listeners);

  return () => {
    const current = eventListeners.get(event);
    if (!current) {
      return;
    }
    current.delete(handler);
    if (current.size === 0) {
      eventListeners.delete(event);
    }
  };
};

const dispatchNativeEvent = (event, detail) => {
  const listeners = eventListeners.get(event);
  if (listeners) {
    for (const listener of listeners) {
      try {
        listener({ payload: detail });
      } catch (error) {
        console.error(`[electron:preload] listener failed for ${event}:`, error);
      }
    }
  }

  try {
    const domEvent = detail === undefined
      ? new Event(event)
      : new CustomEvent(event, { detail });
    window.dispatchEvent(domEvent);
  } catch (error) {
    console.error(`[electron:preload] failed to dispatch DOM event ${event}:`, error);
  }
};

ipcRenderer.on('openchamber:emit', (_evt, payload) => {
  if (!payload || typeof payload !== 'object') {
    return;
  }

  const event = typeof payload.event === 'string' ? payload.event : '';
  if (!event) {
    return;
  }

  dispatchNativeEvent(event, payload.detail);
});

const relayDevTunnelPorts = new Map();
let relayDevTunnelHandler = null;
ipcRenderer.on('openchamber:relay-dev-tunnel-connect', (event, payload) => {
  if (!isLocalPage || !payload || typeof payload.connectionId !== 'string' || !event.ports?.[0]) return;
  const port = event.ports[0];
  relayDevTunnelPorts.set(payload.connectionId, port);
  const upstream = typeof payload.upstream === 'string' ? payload.upstream : 'host';
  port.onmessage = (messageEvent) => relayDevTunnelHandler?.({
    connectionId: payload.connectionId,
    remotePort: payload.remotePort,
    upstream,
    message: messageEvent.data,
  });
  port.start();
  relayDevTunnelHandler?.({ connectionId: payload.connectionId, remotePort: payload.remotePort, upstream, message: { type: 'connect' } });
});

const desktopBridge = {
  invoke: (cmd, args) => ipcRenderer.invoke('openchamber:invoke', cmd, args || {}),
  openDialog: (options) => ipcRenderer.invoke('openchamber:dialog:open', options || {}),
  grantFileAccess: (filePath) => ipcRenderer.invoke('openchamber:file:grant-existing', filePath),
  listen: async (event, handler) => addListener(event, handler),
  pathForFile: (file) => webUtils.getPathForFile(file),
};

if (isLocalPage) {
  desktopBridge.openExternal = (url) => ipcRenderer.invoke('openchamber:invoke', 'desktop_open_external_url', { url });
  desktopBridge.pickThemeFile = () => ipcRenderer.invoke('openchamber:invoke', 'desktop_pick_theme_file', {});
  desktopBridge.fileDownload = {
    open: (suggestedName) => ipcRenderer.invoke('openchamber:invoke', 'desktop_file_download_open', { suggestedName }),
    write: (id, chunk) => ipcRenderer.invoke('openchamber:invoke', 'desktop_file_download_write', { id, chunk }),
    finish: (id) => ipcRenderer.invoke('openchamber:invoke', 'desktop_file_download_finish', { id }),
    abort: (id) => ipcRenderer.invoke('openchamber:invoke', 'desktop_file_download_abort', { id }),
    reveal: (filePath) => ipcRenderer.invoke('openchamber:invoke', 'desktop_reveal_path', { path: filePath }),
  };
  if (process.platform === 'linux') {
    desktopBridge.clipboard = {
      readSelection: () => ipcRenderer.invoke('openchamber:invoke', 'desktop_clipboard_read_selection', {}),
      writeSelection: (text) => ipcRenderer.invoke('openchamber:invoke', 'desktop_clipboard_write_selection', { text }),
    };
  }
  desktopBridge.relayDevTunnelListen = (handler) => {
    relayDevTunnelHandler = typeof handler === 'function' ? handler : null;
  };
  desktopBridge.relayDevTunnelPost = (connectionId, message) => {
    relayDevTunnelPorts.get(connectionId)?.postMessage(message);
    if (message?.type === 'close') relayDevTunnelPorts.delete(connectionId);
  };
}

contextBridge.exposeInMainWorld('__OPENCHAMBER_DESKTOP__', desktopBridge);
