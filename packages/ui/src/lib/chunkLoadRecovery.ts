import { lazy } from 'react';
import { isVSCodeRuntime } from './desktop';

const RETRIES = 1;
const RETRY_DELAY_MS = 250;

const DYNAMIC_IMPORT_ERROR_PATTERNS = [
  /Importing a module script failed/i,
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Loading chunk \S+ failed/i,
  /ChunkLoadError/i,
];

function readErrorText(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}\n${error.message}\n${error.stack ?? ''}`;
  }

  if (typeof error === 'string') {
    return error;
  }

  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function isDynamicImportError(error: unknown): boolean {
  const text = readErrorText(error);
  return DYNAMIC_IMPORT_ERROR_PATTERNS.some((pattern) => pattern.test(text));
}

const partLoadFailedListeners = new Set<() => void>();

export function subscribePartLoadFailed(listener: () => void): () => void {
  partLoadFailedListeners.add(listener);
  return () => {
    partLoadFailedListeners.delete(listener);
  };
}

function reportPartLoadFailed(error: unknown): boolean {
  if (typeof window === 'undefined' || isVSCodeRuntime() || !isDynamicImportError(error)) {
    return false;
  }
  for (const listener of partLoadFailedListeners) listener();
  return true;
}

async function importWithRetries<T>(load: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await load();
    } catch (error) {
      if (!isDynamicImportError(error) || attempt >= RETRIES) {
        throw error;
      }

      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * (attempt + 1)));
    }
  }
}

export async function importWithChunkRecovery<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await importWithRetries(load);
  } catch (error) {
    reportPartLoadFailed(error);
    throw error;
  }
}

const NotLoaded = () => null;

export const lazyWithChunkRecovery: typeof lazy = (load) => lazy(() => importWithRetries(load).catch((error) => {
  if (!reportPartLoadFailed(error)) throw error;
  // SAFETY: NotLoaded reads no props and renders nothing, so it can stand in for any component.
  return { default: NotLoaded as never };
}));
