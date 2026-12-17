import path from 'node:path';
import { attachMacVibrancy } from './mac-vibrancy.mjs';
import { attachWindowsAcrylic } from './windows-acrylic.mjs';

export const isNativeWindowVisible = (window) => Boolean(
  window && !window.isDestroyed() && window.isVisible() && !window.isMinimized(),
);

export const attachWindowEvents = (window, emit, platform = process.platform, desktop) => {
  const reportVisibility = () => emit(window, 'openchamber:window-visibility', isNativeWindowVisible(window));
  for (const event of ['show', 'hide', 'minimize', 'restore']) window.on(event, reportVisibility);

  if (platform === 'win32' && desktop) attachWindowsAcrylic(window, desktop);
  if (platform === 'darwin') {
    if (desktop) {
      const { app, isLocalSender, log } = desktop;
      const directory = app.isPackaged ? process.resourcesPath : path.join(import.meta.dirname, '.cache');
      attachMacVibrancy(window, directory, isLocalSender, log);
    }
    const reportLayoutChange = () => emit(window, 'openchamber:window-resized');
    for (const event of ['resize', 'enter-full-screen', 'leave-full-screen']) {
      window.on(event, reportLayoutChange);
    }
  }
};
