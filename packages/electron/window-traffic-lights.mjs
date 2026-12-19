import { macTrafficLightPositionForHeader } from './macos-titlebar.mjs';

const MAX_HEADER_HEIGHT = 200;
const APP_DOCUMENTS = new Set(['', '/index.html', '/mini-chat.html']);

const withoutTrailingSlashes = (pathname) => pathname.replace(/\/+$/, '');

const hasSameSchemeAndHost = (a, b) => a.protocol === b.protocol && a.host === b.host;

const isAppDocument = (raw, appUrls) => {
  if (!URL.canParse(raw)) return false;
  const page = new URL(raw);
  const pagePath = withoutTrailingSlashes(page.pathname);
  return appUrls.some((candidate) => {
    if (!candidate || !URL.canParse(candidate)) return false;
    const base = new URL(candidate);
    if (!hasSameSchemeAndHost(base, page)) return false;
    const basePath = withoutTrailingSlashes(base.pathname);
    return pagePath.startsWith(basePath) && APP_DOCUMENTS.has(pagePath.slice(basePath.length));
  });
};

const applyMacTrafficLightPosition = (browserWindow) => {
  if (browserWindow.isDestroyed()) return;
  try {
    browserWindow.setWindowButtonPosition(macTrafficLightPositionForHeader(browserWindow.__ocHeaderHeight));
  } catch {}
};

const refreshMacTrafficLights = (browserWindow) => {
  if (browserWindow.isDestroyed()) return;
  try {
    browserWindow.setWindowButtonVisibility(true);
  } catch {}
  applyMacTrafficLightPosition(browserWindow);
};

export const attachMacTrafficLightRefreshers = (browserWindow, { restore = false } = {}) => {
  if (process.platform !== 'darwin') return;
  const refresh = () => refreshMacTrafficLights(browserWindow);
  if (restore) {
    browserWindow.on('minimize', refresh);
    browserWindow.on('restore', () => {
      refresh();
      setTimeout(refresh, 250);
    });
  }
  for (const event of ['show', 'focus', 'leave-full-screen']) browserWindow.on(event, refresh);
  browserWindow.webContents.on('did-navigate', () => {
    browserWindow.__ocHeaderHeight = undefined;
    applyMacTrafficLightPosition(browserWindow);
  });
};

export const setMacTrafficLightHeaderHeight = (browserWindow, senderFrame, height, readAppUrls) => {
  if (process.platform !== 'darwin') return null;
  if (!browserWindow || browserWindow.isDestroyed() || !senderFrame
    || senderFrame !== browserWindow.webContents.mainFrame
    || !isAppDocument(senderFrame.url, readAppUrls())) {
    throw new Error('IPC not available for this origin');
  }
  if (!Number.isFinite(height) || height <= 0 || height > MAX_HEADER_HEIGHT) throw new Error('Invalid header height');
  browserWindow.__ocHeaderHeight = height;
  applyMacTrafficLightPosition(browserWindow);
  return null;
};
