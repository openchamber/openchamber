import type { RuntimeAPIs } from '@/lib/api/types';

let registeredRuntimeAPIs: RuntimeAPIs | null = null;

export const registerRuntimeAPIs = (apis: RuntimeAPIs | null): void => {
  registeredRuntimeAPIs = apis;
};

export const getRegisteredRuntimeAPIs = (): RuntimeAPIs | null => {
  if (registeredRuntimeAPIs) {
    return registeredRuntimeAPIs;
  }

  // SAFETY: a runtime that publishes its APIs on the page sets window.__OPENCHAMBER_RUNTIME_APIS__; any other global window lacks it.
  const runtimeWindow = (globalThis as { window?: { __OPENCHAMBER_RUNTIME_APIS__?: RuntimeAPIs } }).window;
  if (runtimeWindow === undefined) {
    return null;
  }

  return runtimeWindow.__OPENCHAMBER_RUNTIME_APIS__ ?? null;
};
