import path from 'node:path';
import { attachMacVibrancy, setMacWindowAppearance } from './mac-vibrancy.mjs';
import { attachWindowsAcrylic, supportsAcrylic } from './windows-acrylic.mjs';
import { linuxTransparencyPreference } from './linux-window-blur.mjs';
import { takeWindowTransparencyFailure } from './linux-window-blur-start.mjs';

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

const attachLinuxBlur = (window) => (enabled) => {
  if (enabled && !window.isDestroyed()) window.setBackgroundColor('#00000000');
};

function attachWindowTransparency(window, desktop) {
  const { app, isLocalSender, log, readSettingsRoot, mutateSettingsRoot, windowBlur, opaqueBackground } = desktop;
  const directory = addonDirectory(app);
  const preference = windowBlur?.supported ? linuxTransparencyPreference(app.getPath('userData')) : {
    read: () => readSettingsRoot().desktopWindowTransparency !== false,
    write: enabled => mutateSettingsRoot(root => { root.desktopWindowTransparency = enabled; }),
  };
  const readTransparency = () => {
    const preferred = preference.read();
    return preferred && windowBlur?.supported && !windowBlur.active ? 'after-restart' : preferred;
  };
  const enabled = readTransparency() === true;
  const attach = () => {
    if (windowBlur?.supported) return attachLinuxBlur(window);
    if (supportsAcrylic()) return attachWindowsAcrylic(window, enabled);
    return attachMacVibrancy(window, directory, isLocalSender, log, enabled, opaqueBackground);
  };
  const apply = attach();
  const contents = window.webContents;
  backdrops.set(window, apply);
  window.once('closed', () => backdrops.delete(window));
  contents.ipc.handle('openchamber:window-transparency', async (event, value) => {
    if (event.senderFrame !== contents.mainFrame) throw new Error('Main frame required');
    if (value === undefined) return readTransparency();
    if (!isLocalSender(contents) || typeof value !== 'boolean') throw new Error('Invalid window preference');
    await preference.write(value);
    const next = readTransparency();
    for (const [owner, update] of backdrops) {
      if (owner.isDestroyed()) continue;
      update(next === true);
      owner.webContents.send('openchamber:window-transparency', next);
    }
    return next;
  });
}

const answerTransparencyFailure = (contents, isLocalSender) => {
  contents.ipc.handle('openchamber:take-window-transparency-failure', (event) => {
    if (event.senderFrame !== contents.mainFrame || !isLocalSender(contents)) throw new Error('Local main frame required');
    return takeWindowTransparencyFailure();
  });
};

export const isNativeWindowVisible = (window) => Boolean(
  window && !window.isDestroyed() && window.isVisible() && !window.isMinimized(),
);

export const attachWindowEvents = (window, emit, platform = process.platform, desktop) => {
  const reportVisibility = () => emit(window, 'openchamber:window-visibility', isNativeWindowVisible(window));
  for (const event of ['show', 'hide', 'minimize', 'restore']) window.on(event, reportVisibility);
  window.on('focus', () => emit(window, 'openchamber:window-focus', true));
  window.on('blur', () => emit(window, 'openchamber:window-focus', false));

  if (desktop && (process.platform === 'darwin' || supportsAcrylic() || desktop.windowBlur?.supported)) attachWindowTransparency(window, desktop);
  if (desktop && platform === 'linux') answerTransparencyFailure(window.webContents, desktop.isLocalSender);
  if (platform === 'darwin') {
    const reportLayoutChange = () => emit(window, 'openchamber:window-resized');
    for (const event of ['resize', 'enter-full-screen', 'leave-full-screen']) {
      window.on(event, reportLayoutChange);
    }
  }
};
