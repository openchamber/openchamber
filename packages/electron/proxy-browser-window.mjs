import { hardenProxyBrowserWindow, isProxyBrowserEligible, proxyBrowserPartition } from './proxy-browser-security.mjs';

export const createProxyBrowserWindowOpener = ({ BrowserWindow, isBlocked, isLocalSender }) => async (host, sender) => {
  if (!isLocalSender(sender)) throw new Error('Proxy browser windows can only be opened from the local app');
  let url;
  try {
    url = new URL(host.url);
  } catch {
    throw new Error('Invalid saved host URL');
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Proxy browser requires a saved HTTPS URL without credentials');
  if (!isProxyBrowserEligible(host)) throw new Error('Proxy browser requires an opted-in direct host');
  const window = new BrowserWindow({
    title: host.label,
    width: 1200,
    height: 800,
    show: false,
    webPreferences: {
      partition: proxyBrowserPartition(host.id, url.origin),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  window.__ocProxyHostId = host.id;
  hardenProxyBrowserWindow(window);
  const destroyWhenBlocked = (event) => {
    if (!isBlocked()) return;
    event.preventDefault();
    window.destroy();
  };
  window.webContents.on('will-navigate', destroyWhenBlocked);
  window.webContents.on('will-redirect', destroyWhenBlocked);
  window.once('ready-to-show', () => window.show());
  try {
    await window.loadURL(url.href);
  } catch (error) {
    if (!window.isDestroyed()) {
      window.webContents.stop();
      if (!window.isDestroyed()) window.destroy();
    }
    throw error;
  }
};
