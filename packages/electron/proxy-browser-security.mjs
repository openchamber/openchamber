import { createHash } from 'node:crypto';

export function proxyBrowserPartition(hostId, origin) {
  const identity = createHash('sha256').update(`${hostId}\n${origin}`).digest('hex').slice(0, 32);
  return `persist:openchamber-proxy-${identity}`;
}

export function isProxyBrowserEligible(host) {
  if (!host?.proxyBrowser || host.relay || host.sshForwarded) return false;
  try {
    const url = new URL(host.url);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function hardenProxyBrowserWindow(window) {
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const allowHttps = (target) => {
    try {
      return new URL(target).protocol === 'https:';
    } catch {
      return false;
    }
  };
  contents.on('will-navigate', (event, target) => {
    if (!allowHttps(target)) event.preventDefault();
  });
  contents.on('will-redirect', (event, target) => {
    if (!allowHttps(target)) event.preventDefault();
  });

  const deny = (_contents, _permission, callback) => callback(false);
  const browserSession = contents.session;
  browserSession.setPermissionRequestHandler(deny);
  browserSession.setPermissionCheckHandler(() => false);
  browserSession.setDevicePermissionHandler(() => false);
}

