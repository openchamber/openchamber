import { useSyncExternalStore } from 'react';
import { getElectronRuntime } from './desktopRuntime';

export const canSetWindowTransparency = () => !!getElectronRuntime()?.setWindowTransparency;

function subscribe(onChange: () => void) {
  if (!getElectronRuntime()?.windowTransparency) return () => {};
  window.addEventListener('openchamber:window-transparency', onChange);
  return () => window.removeEventListener('openchamber:window-transparency', onChange);
}

function readTransparency() {
  const shell = getElectronRuntime();
  if (shell?.runtime !== 'electron') return false;
  return shell.windowTransparency?.() ?? (window.__OPENCHAMBER_PLATFORM__ === 'darwin' || !!shell.acrylic);
}

export const useWindowTransparency = () => useSyncExternalStore(subscribe, readTransparency, () => false);

const readAfterRestart = () => getElectronRuntime()?.windowTransparencyAfterRestart?.() === true;

export const useWindowTransparencyAfterRestart = () => useSyncExternalStore(subscribe, readAfterRestart, () => false);
