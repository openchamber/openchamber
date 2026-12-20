type ElectronRuntimeGlobal = NonNullable<Window['__OPENCHAMBER_ELECTRON__']>;

export const getElectronRuntime = (): ElectronRuntimeGlobal | null =>
  globalThis.window?.__OPENCHAMBER_ELECTRON__ ?? null;

export const getElectronPlatform = (): string | null => globalThis.window?.__OPENCHAMBER_PLATFORM__ ?? null;

export const isElectronShell = (): boolean => getElectronRuntime()?.runtime === 'electron';

export const isDesktopTransparentWindow = (): boolean => getElectronRuntime()?.transparentWindow === true;
