import { app, BrowserWindow, session } from 'electron';

import { installDirectAssetProtocol } from './direct-asset-scheme.mjs';
import { installDirectDocumentProtocol } from './direct-document-scheme.mjs';
import { createDirectSessions } from './direct-session.mjs';
import { createDirectSessionOptInStore, directSessionOptInFilePath } from './direct-session-opt-in.mjs';
import { handleDirectSocketEvent } from './direct-session-socket.mjs';

const DIRECT_SESSION_COMMANDS = new Set([
  'desktop_direct_session_set_opt_in',
  'desktop_direct_session_status',
  'desktop_direct_session_login',
  'desktop_direct_fetch_start',
  'desktop_direct_fetch_read',
  'desktop_direct_fetch_cancel',
]);

export const DIRECT_ASSET_URL_CHANNEL = 'openchamber:direct-asset-url';
export const DIRECT_DOCUMENT_URL_CHANNEL = 'openchamber:direct-document-url';
export const DIRECT_SOCKET_IPC_CHANNEL = 'openchamber:direct-socket-ipc';

export const createDirectSessionCommands = ({
  readHosts = () => [],
  emitToWindow = () => {},
  isTrustedAppWindow = () => false,
  devTunnelClient = async () => { throw new Error('The dev preview tunnel is unavailable'); },
  appSession = session.defaultSession,
  log = console,
} = {}) => {
  const openTunnel = async (options) => {
    const client = await devTunnelClient();
    const opened = await client.open(options);
    return { ...opened, close: () => client.close({ baseUrl: options.baseUrl, port: options.port, upstream: options.upstream }) };
  };
  const directSessions = createDirectSessions({
    sessionFromPartition: (partition) => session.fromPartition(partition),
    createLoginWindow: (options) => {
      const loginWindow = new BrowserWindow({
        title: 'Sign in',
        width: 960,
        height: 720,
        show: false,
        autoHideMenuBar: true,
        ...options,
      });
      loginWindow.once('ready-to-show', () => {
        if (!loginWindow.isDestroyed()) loginWindow.show();
      });
      return loginWindow;
    },
    readHosts,
    isTrustedAppWindow,
    openTunnel,
    emitToWindow,
    appSession,
    optInStore: createDirectSessionOptInStore(directSessionOptInFilePath(app.getPath('userData')), { log }),
    log,
  });
  installDirectAssetProtocol(appSession, directSessions);
  installDirectDocumentProtocol(appSession, (request) => directSessions.handleDocumentRequest(request));
  const watchedSenders = new Set();
  const senderIdOf = (browserWindow, senderWebContents) => senderWebContents?.id ?? browserWindow?.webContents?.id ?? null;
  const watchSender = (senderWebContents) => {
    if (!senderWebContents || watchedSenders.has(senderWebContents.id)) return;
    watchedSenders.add(senderWebContents.id);
    senderWebContents.once('destroyed', () => {
      watchedSenders.delete(senderWebContents.id);
      directSessions.cancelSender(senderWebContents.id);
    });
  };

  const invoke = async (browserWindow, command, args = {}, senderWebContents = null) => {
    const senderId = senderIdOf(browserWindow, senderWebContents);
    switch (command) {
      case 'desktop_direct_session_set_opt_in': {
        const hostId = String(args.hostId || '');
        if (!readHosts().some((host) => host?.id === hostId)) return { ok: false };
        return directSessions.setOptIn(hostId, args.enabled === true);
      }
      case 'desktop_direct_session_status':
        return directSessions.statusForUrl(String(args.url || ''));
      case 'desktop_direct_session_login': {
        const hostId = String(args.hostId || '');
        void directSessions.login(hostId).then((result) => {
          emitToWindow(browserWindow, 'openchamber:direct-session', { hostId, ...result });
        }).catch((error) => log.warn('[electron] direct session login failed:', error));
        return { status: 'opened' };
      }
      case 'desktop_direct_fetch_start': {
        watchSender(senderWebContents);
        return directSessions.startRequest({
          senderId,
          runtimeKey: browserWindow?.__ocRuntimeKey || browserWindow?.__ocRuntimeConfig?.runtimeKey || '',
          url: String(args.url || ''),
          method: String(args.method || 'GET'),
          headers: Array.isArray(args.headers) ? args.headers : [],
          body: args.body ?? null,
          bodyKind: args.bodyKind === 'text' || args.bodyKind === 'bytes' ? args.bodyKind : 'none',
        });
      }
      case 'desktop_direct_fetch_read':
        return directSessions.readChunk({ senderId, requestId: String(args.requestId || '') });
      case 'desktop_direct_fetch_cancel':
        return directSessions.cancel({ senderId, requestId: String(args.requestId || '') });
      default:
        return null;
    }
  };

  const handleAssetUrlEvent = (event, url) => {
    try {
      event.returnValue = directSessions.mintAssetUrl({
        senderFrame: event.senderFrame,
        senderWebContents: event.sender,
        url: String(url || ''),
      });
    } catch (error) {
      log.warn?.('[direct-session] could not mint a passive asset URL:', error?.message || error);
      event.returnValue = null;
    }
  };

  const handleDocumentUrlEvent = (event, url) => {
    try {
      event.returnValue = directSessions.mintDocumentUrl({
        senderFrame: event.senderFrame,
        senderWebContents: event.sender,
        url: String(url || ''),
      });
    } catch (error) {
      log.warn?.('[direct-session] could not mint a document URL:', error?.message || error);
      event.returnValue = null;
    }
  };

  const handleSocketEvent = (event, args) => handleDirectSocketEvent({
    event,
    args,
    sessions: directSessions,
    windowForSender: (sender) => BrowserWindow.fromWebContents(sender),
    watchSender,
    isTrustedAppWindow,
  });

  const installIpc = (ipc) => {
    ipc.on(DIRECT_ASSET_URL_CHANNEL, handleAssetUrlEvent);
    ipc.on(DIRECT_DOCUMENT_URL_CHANNEL, handleDocumentUrlEvent);
    ipc.on(DIRECT_SOCKET_IPC_CHANNEL, handleSocketEvent);
  };

  return {
    handles: (command) => DIRECT_SESSION_COMMANDS.has(command),
    installIpc,
    invoke,
    annotateHosts: (hosts) => hosts.map((host) => (
      directSessions.isOptedIn(host.id) ? { ...host, directSession: true } : host
    )),
    isOptedInUrl: (url) => directSessions.statusForUrl(url).directSession,
    reconcileHosts: (hosts) => directSessions.reconcileHosts(hosts),
    onRuntimeKey: (senderWebContents, runtimeKey) => directSessions.retireForRuntimeChange(senderWebContents?.id ?? null, runtimeKey),
    openDevTunnel: (options) => directSessions.openDevTunnel(options),
    sessionFetchForUrl: (url) => directSessions.sessionFetchForUrl(url),
    closeAndFlush: () => {
      directSessions.closeAll();
      return directSessions.flush();
    },
  };
};
