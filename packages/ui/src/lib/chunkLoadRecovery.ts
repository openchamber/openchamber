import { lazy } from 'react';
import { isVSCodeRuntime } from './desktop';
import { getBootstrapMessages, readStoredLocaleForBootstrap } from './i18n/bootstrap';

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

function showStartupLoadFailed(): void {
  const root = document.getElementById('root');
  if (!root) return;
  const messages = getBootstrapMessages(readStoredLocaleForBootstrap());
  const title = document.createElement('p');
  title.className = 'typography-ui-header font-semibold';
  title.textContent = messages.startupLoadFailed;
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'rounded-md border border-border px-4 py-1.5 typography-ui-label hover:bg-interactive-hover';
  reload.textContent = messages.reload;
  reload.addEventListener('click', () => window.location.reload());
  const screen = document.createElement('main');
  screen.className = 'flex min-h-dvh flex-col items-center justify-center gap-4 bg-background p-6 text-center text-foreground';
  screen.append(title, reload);
  root.replaceChildren(screen);
}

export function importAtStartup<T>(load: () => Promise<T>): Promise<T> {
  return importWithRetries(load).catch((error) => {
    if (isDynamicImportError(error)) showStartupLoadFailed();
    throw error;
  });
}

export function startApp(start: () => Promise<void>): void {
  start().catch((error) => {
    console.error('[startup] OpenChamber did not load:', error);
  });
}

const NotLoaded = () => null;

export const importComponentWithChunkRecovery = <T>(load: () => Promise<{ default: T }>): Promise<{ default: T }> => importWithRetries(load).catch((error) => {
  if (!reportPartLoadFailed(error)) throw error;
  // SAFETY: NotLoaded reads no props and renders nothing, so it can stand in for any component.
  return { default: NotLoaded as never };
});

export const lazyWithChunkRecovery: typeof lazy = (load) => lazy(() => importComponentWithChunkRecovery(load));
