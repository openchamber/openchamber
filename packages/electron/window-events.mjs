import path from 'node:path';
import { attachMacVibrancy, setMacWindowAppearance } from './mac-vibrancy.mjs';
import { attachWindowsAcrylic, supportsAcrylic } from './windows-acrylic.mjs';

const backdrops = new Map();
const addonDirectory = (app) => app.isPackaged ? process.resourcesPath : path.join(import.meta.dirname, '.cache');

export function setWindowTheme(window, source, { app, nativeTheme, log, platform = process.platform, setAppearance = setMacWindowAppearance }) {
  if (platform !== 'darwin') {
    nativeTheme.themeSource = source;
    return;
  }
  if (window && !window.isDestroyed()) setAppearance(window, addonDirectory(app), source, log);
  if (nativeTheme.themeSource !== 'system') nativeTheme.themeSource = 'system';
}

function attachWindowTransparency(window, desktop) {
  const { app, isLocalSender, log, readSettingsRoot, mutateSettingsRoot } = desktop;
  const directory = addonDirectory(app);
  const enabled = readSettingsRoot().desktopWindowTransparency !== false;
  const apply = supportsAcrylic()
    ? attachWindowsAcrylic(window, desktop, enabled)
    : attachMacVibrancy(window, directory, isLocalSender, log, enabled);
  const contents = window.webContents;
  backdrops.set(window, apply);
  window.once('closed', () => backdrops.delete(window));
  contents.ipc.handle('openchamber:window-transparency', async (event, value) => {
    if (event.senderFrame !== contents.mainFrame) throw new Error('Main frame required');
    if (value === undefined) return readSettingsRoot().desktopWindowTransparency !== false;
    if (!isLocalSender(contents) || typeof value !== 'boolean') throw new Error('Invalid window preference');
    await mutateSettingsRoot(root => { root.desktopWindowTransparency = value; });
    for (const [owner, update] of backdrops) {
      if (owner.isDestroyed()) continue;
      update(value);
      owner.webContents.send('openchamber:window-transparency', value);
    }
    return value;
  });
}

export const isNativeWindowVisible = (window) => Boolean(
  window && !window.isDestroyed() && window.isVisible() && !window.isMinimized(),
);

export const attachWindowEvents = (window, emit, platform = process.platform, desktop) => {
  const reportVisibility = () => emit(window, 'openchamber:window-visibility', isNativeWindowVisible(window));
  for (const event of ['show', 'hide', 'minimize', 'restore']) window.on(event, reportVisibility);

  if (desktop && (process.platform === 'darwin' || supportsAcrylic())) attachWindowTransparency(window, desktop);
  if (platform === 'darwin') {
    const reportLayoutChange = () => emit(window, 'openchamber:window-resized');
    for (const event of ['resize', 'enter-full-screen', 'leave-full-screen']) {
      window.on(event, reportLayoutChange);
    }
  }
};
