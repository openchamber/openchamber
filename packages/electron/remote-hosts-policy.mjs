import { areRemoteMachinesBlocked, watchEnterprisePolicy } from '@openchamber/web/server/lib/enterprise-mode.js';
import { isProxyBrowserEligible } from './proxy-browser-security.mjs';
import { createProxyBrowserWindowOpener } from './proxy-browser-window.mjs';

const REMOTE_HOSTS_POLICY_MESSAGE = 'Your organization\'s policy turns off other machines on this computer. An administrator can allow them with "remoteMachines": true in the policy file.';

const LOCAL_RUNTIME_KEY = 'local';
const ALWAYS_REFUSED = new Set(['desktop_new_window_for_host', 'desktop_remote_password_login', 'desktop_host_update_server', 'desktop_ssh_connect']);
const REFUSED_OFF_LOCAL = new Set(['desktop_open_host_session', 'desktop_open_host_tracker_item', 'desktop_open_host_workflow_run']);

const trimmed = (value) => (value == null ? '' : String(value).trim());
const originOf = (value) => URL.parse(trimmed(value))?.origin ?? null;

const policyRefusal = () => Object.assign(new Error(REMOTE_HOSTS_POLICY_MESSAGE), { code: 'enterprise_mode' });

export function createRemoteHostsPolicy({
  localHostId,
  hasLocalServer,
  isLocalUrl,
  isPackagedUiUrl,
  localUiUrl,
  localRuntimeConfig,
  mainWindow,
  allWindows,
  switchMainWindowToLocal,
  openLocalWindow,
  stopSshTunnels,
  drainHostActions,
  readStoredDefaultHostId,
  isConfiguredHostUrl,
  openExternal,
  exitApp,
  connectPrompt,
  BrowserWindow,
  showWindow,
  dialog,
  log,
  isLocalSender,
  isPolicyBlocking = areRemoteMachinesBlocked,
  watchPolicy = watchEnterprisePolicy,
}) {
  const isBlocked = () => isPolicyBlocking();
  const openProxyBrowserWindow = createProxyBrowserWindowOpener({ BrowserWindow, isBlocked, isLocalSender });
  let serverUrlRefused = false;
  const isRemoteRuntime = (config) => Boolean(config?.relayHostId) || (Boolean(trimmed(config?.apiBaseUrl)) && !isLocalUrl(config.apiBaseUrl));
  const isRemoteRuntimeKey = (rawKey) => {
    const key = trimmed(rawKey);
    if (key.startsWith('host:')) return key !== `host:${localHostId}` && key !== 'host:__env';
    if (key.startsWith('relay:')) return true;
    const address = key.startsWith('url:') ? key.slice('url:'.length) : key;
    const url = URL.parse(address);
    return Boolean(url && (url.protocol === 'http:' || url.protocol === 'https:') && !isLocalUrl(address) && url.origin !== originOf(localUiUrl()));
  };
  const showsRemoteHost = (window) => Boolean(window.__ocProxyHostId) || isRemoteRuntimeKey(window.__ocRuntimeKey) || isRemoteRuntime(window.__ocRuntimeConfig);
  const localPageFor = (url, remoteApiBaseUrl) => {
    const origin = originOf(url);
    return !url || isPackagedUiUrl(url) || origin === null || origin !== originOf(remoteApiBaseUrl) ? url : localUiUrl();
  };

  const resetWindowToLocal = (window) => {
    if (!window || window.isDestroyed()) return;
    if (window.__ocProxyHostId) {
      window.destroy();
      return;
    }
    if (window === mainWindow()) {
      void switchMainWindowToLocal().catch((error) => log.warn('[remote-hosts] the main window did not return to this computer:', error));
      return;
    }
    const miniChat = window.webContents.getURL().includes('mini-chat');
    window.close();
    if (!miniChat) void Promise.resolve(openLocalWindow()).catch((error) => log.warn('[remote-hosts] a window did not reopen on this computer:', error));
  };

  const applyPolicy = () => {
    if (!isBlocked()) return;
    log.info('[remote-hosts] the policy turned other machines off; windows return to this computer');
    void Promise.resolve(stopSshTunnels()).catch((error) => log.warn('[remote-hosts] SSH tunnels did not stop:', error));
    for (const window of allWindows()) {
      if (!window.isDestroyed() && showsRemoteHost(window)) resetWindowToLocal(window);
    }
  };
  watchPolicy({ onChange: applyPolicy });

  const askUser = async (options) => {
    const visible = BrowserWindow.getAllWindows().find((window) => !window.isDestroyed() && window.isVisible());
    if (visible) {
      showWindow(visible);
      visible.focus();
    }
    try {
      return (visible ? await dialog.showMessageBox(visible, options) : await dialog.showMessageBox(options)).response;
    } catch (error) {
      log.warn('[electron] connect deep-link confirmation failed:', error);
      return options.cancelId ?? 0;
    }
  };

  return {
    isBlocked,
    isProxyBrowserEligible,
    openProxyBrowserWindow,

    effectiveHostsConfig: (config) => (isBlocked() ? { ...config, defaultHostId: localHostId } : config),

    refusesHost: (hostId) => {
      const refused = isBlocked() && trimmed(hostId) !== localHostId;
      if (refused) log.info('[remote-hosts] refused to switch a window to another machine', { hostId });
      return refused;
    },

    localWindowOptions: (options) => {
      if (!isBlocked() || !isRemoteRuntime(options.runtimeConfig)) return options;
      return { ...options, url: localPageFor(options.url, options.runtimeConfig.apiBaseUrl), runtimeConfig: { ...localRuntimeConfig(), runtimeKey: LOCAL_RUNTIME_KEY, explicitRuntime: true } };
    },

    localMainWindowArgs: (url, localOrigin, bootOutcome, runtimeConfig = {}) => {
      if (!isBlocked() || !isRemoteRuntime(runtimeConfig)) return [url, localOrigin, bootOutcome, runtimeConfig];
      return [localPageFor(url, runtimeConfig.apiBaseUrl) || localUiUrl(), localOrigin, { target: 'local', status: 'ok', localAvailable: true }, localRuntimeConfig()];
    },

    guardSshManager: (manager) => {
      const connect = manager.connect.bind(manager);
      manager.connect = (id) => (isBlocked() ? Promise.reject(policyRefusal()) : connect(id));
      return manager;
    },

    serverUrlOverride: async (url) => {
      if (!url || !isBlocked() || isLocalUrl(url)) return url;
      if (!serverUrlRefused) {
        serverUrlRefused = true;
        log.warn('[remote-hosts] OPENCHAMBER_SERVER_URL points at another machine; the policy keeps OpenChamber on this computer', { url });
        const notice = askUser({ type: 'info', title: 'Other machines are turned off', message: REMOTE_HOSTS_POLICY_MESSAGE, detail: `OPENCHAMBER_SERVER_URL points at ${url}.`, buttons: ['OK'] });
        if (!hasLocalServer()) {
          await notice;
          exitApp();
          return new Promise(() => {});
        }
      }
      return '';
    },

    confirmConnect: async (pairing) => {
      if (isBlocked()) {
        await askUser({ type: 'info', title: 'Other machines are turned off', message: REMOTE_HOSTS_POLICY_MESSAGE, buttons: ['OK'] });
        return false;
      }
      return (await askUser({ type: 'warning', ...connectPrompt(pairing), defaultId: 1, cancelId: 1 })) === 0;
    },

    intercepts: (window, command, args) => {
      if (!isBlocked()) return false;
      if (command === 'desktop_set_window_runtime_key') {
        if (isRemoteRuntimeKey(args?.runtimeKey)) queueMicrotask(() => resetWindowToLocal(window));
        return false;
      }
      if (command === 'desktop_hosts_set') {
        const input = args?.input ?? args?.config;
        if (input instanceof Object) input.defaultHostId = readStoredDefaultHostId();
        return false;
      }
      if (command === 'desktop_new_window_at_url') return !isLocalUrl(trimmed(args?.url));
      if (command === 'desktop_open_external_url') return isConfiguredHostUrl(trimmed(args?.url));
      if (REFUSED_OFF_LOCAL.has(command)) return trimmed(args?.runtimeKey) !== LOCAL_RUNTIME_KEY;
      return ALWAYS_REFUSED.has(command) || command === 'desktop_take_pending_host_actions' || command === 'desktop_host_probe';
    },

    answer: async (command, args) => {
      if (command === 'desktop_take_pending_host_actions') {
        drainHostActions();
        return [];
      }
      if (command === 'desktop_host_probe') return { status: 'unreachable', latencyMs: 0 };
      if (command === 'desktop_open_external_url') {
        await openExternal(trimmed(args?.url));
        return null;
      }
      throw policyRefusal();
    },
  };
}
