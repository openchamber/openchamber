import React from 'react';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useDirectorySync } from '@/sync/sync-context';
import { isWebRuntime } from '@/lib/desktop';
import { PWA_RECENT_SESSIONS_STORAGE_KEY } from '@/lib/pwa';

type RecentSessionShortcut = {
  sessionId: string;
  title: string;
};

type ManifestSyncWindow = Window & {
  __OPENCHAMBER_UPDATE_PWA_MANIFEST__?: () => void;
};

const MAX_RECENT_SHORTCUTS = 3;
const MANIFEST_UPDATE_DELAY_MS = 2_000;

const normalizeRecentTitle = (value: string | undefined, fallback: string): string => {
  if (typeof value !== 'string') {
    return fallback;
  }
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return fallback;
  }
  return normalized.slice(0, 48);
};

const buildRecentShortcuts = (
  sessions: Array<{ id: string; title?: string }>,
  currentSessionId: string | null,
): RecentSessionShortcut[] => {
  const current = currentSessionId ? sessions.find((session) => session.id === currentSessionId) : undefined;
  const shortcuts: RecentSessionShortcut[] = [];
  const seen = new Set<string>();

  const add = (session: { id: string; title?: string }) => {
    const sessionId = typeof session.id === 'string' ? session.id.trim() : '';
    if (!sessionId || seen.has(sessionId)) return;

    seen.add(sessionId);
    shortcuts.push({
      sessionId,
      title: normalizeRecentTitle(session.title, `Session ${shortcuts.length + 1}`),
    });
  };

  if (current) add(current);
  for (const session of sessions) {
    if (shortcuts.length >= MAX_RECENT_SHORTCUTS) break;
    add(session);
  }

  return shortcuts;
};

export const usePwaManifestSync = () => {
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const signature = useDirectorySync(React.useCallback(
    (state) => JSON.stringify(buildRecentShortcuts(state.session, currentSessionId)),
    [currentSessionId],
  ));
  const hasRecentShortcuts = signature !== '[]';

  React.useEffect(() => {
    if (typeof window === 'undefined' || !isWebRuntime()) {
      return;
    }

    try {
      if (!hasRecentShortcuts) {
        localStorage.removeItem(PWA_RECENT_SESSIONS_STORAGE_KEY);
      } else {
        localStorage.setItem(PWA_RECENT_SESSIONS_STORAGE_KEY, signature);
      }
    } catch {
      return;
    }

    const timer = window.setTimeout(() => {
      const win = window as ManifestSyncWindow;
      win.__OPENCHAMBER_UPDATE_PWA_MANIFEST__?.();
    }, MANIFEST_UPDATE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [hasRecentShortcuts, signature]);
};
