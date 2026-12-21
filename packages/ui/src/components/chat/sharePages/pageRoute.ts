import React from 'react';

import { useMobileAppActions } from '@/apps/mobileAppContext';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';

export type SharedPageRoute =
  | { kind: 'received'; receivedId: string }
  | { kind: 'sent'; sessionId: string; callId: string };

const SENT_PREFIX = 'sent:';

export const sharedPageTarget = (route: SharedPageRoute): string => (
  route.kind === 'received'
    ? route.receivedId
    : `${SENT_PREFIX}${encodeURIComponent(route.sessionId)}:${encodeURIComponent(route.callId)}`
);

const decodedPart = (part: string | undefined): string | null => {
  if (!part) return null;
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
};

export const parseSharedPageTarget = (target: string): SharedPageRoute => {
  if (!target.startsWith(SENT_PREFIX)) return { kind: 'received', receivedId: target };
  const parts = target.slice(SENT_PREFIX.length).split(':');
  const sessionId = decodedPart(parts[0]);
  const callId = decodedPart(parts[1]);
  if (parts.length !== 2 || !sessionId || !callId) return { kind: 'received', receivedId: target };
  return { kind: 'sent', sessionId, callId };
};

export const openSharedPageTab = (route: SharedPageRoute, title: string, reveal = true) => {
  const directory = resolveEffectiveDirectory();
  if (!directory) return;
  const target = sharedPageTarget(route);
  useUIStore.getState().openContextPanelTab(
    directory,
    { mode: 'pages', targetPath: target, dedupeKey: target, label: title },
    reveal ? undefined : { reveal: false },
  );
};

export const sharedPageTabLabel = (route: SharedPageRoute): string | null => {
  const directory = resolveEffectiveDirectory();
  if (!directory) return null;
  const target = sharedPageTarget(route);
  const tabs = useUIStore.getState().contextPanelByDirectory[normalizeContextPanelDirectoryKey(directory)]?.tabs ?? [];
  const tab = tabs.find((entry) => entry.mode === 'pages' && entry.targetPath === target);
  return tab ? tab.label ?? '' : null;
};

export function useOpenSharedPage() {
  const mobile = useMobileAppActions();
  return React.useCallback((route: SharedPageRoute, title: string) => {
    if (mobile) mobile.openSharedPage(route, title);
    else openSharedPageTab(route, title);
  }, [mobile]);
}
