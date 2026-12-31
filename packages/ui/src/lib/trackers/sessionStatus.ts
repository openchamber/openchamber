import { isElectronShell } from '@/lib/desktop';
import { getLocalDesktopOrigin } from '@/lib/desktopCurrentHost';
import { isRelayModeActive } from '@/lib/relay/runtime-tunnel';
import { getRuntimeApiBaseUrl, getRuntimeKey } from '@/lib/runtime-switch';
import { readTrackerDescriptor, whenTrackerListHeld } from './registry';
import type { TrackerAPI, TrackerSessionStatusPostInput } from './types';

function httpOriginOf(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

export function resolveTrackerSessionOrigin(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  if (isRelayModeActive()) return undefined;
  const apiOrigin = httpOriginOf(getRuntimeApiBaseUrl());
  if (apiOrigin) return apiOrigin;
  if (isElectronShell()) {
    return httpOriginOf(getLocalDesktopOrigin());
  }
  return httpOriginOf(window.location.origin);
}

const SESSION_START_LIST_WAIT_MS = 2 * 60_000;

export async function postTrackerSessionStarted(
  trackers: TrackerAPI | undefined,
  provider: string,
  args: { sessionId: string; identifier: string; instance?: string },
  listWaitMs = SESSION_START_LIST_WAIT_MS,
): Promise<void> {
  if (!trackers) return;
  const runtimeKey = getRuntimeKey();
  if (!(await whenTrackerListHeld(listWaitMs))) {
    console.warn(`[trackers] Session ${args.sessionId} was not reported on ${provider}: the tracker list did not load.`);
    return;
  }
  if (getRuntimeKey() !== runtimeKey) return;
  const descriptor = readTrackerDescriptor(provider);
  if (!descriptor.capabilities.sessionComments) return;
  const status: TrackerSessionStatusPostInput = {
    kind: 'started',
    sessionId: args.sessionId,
    identifier: args.identifier,
    sessionOrigin: resolveTrackerSessionOrigin(),
  };
  if (args.instance) status.instance = args.instance;
  const result = await trackers.sessionStatusPost(descriptor.id, status).catch(() => undefined);
  if (result && result.connected && !result.posted && result.skipped === 'origin-not-public') {
    console.warn(`[trackers] Session ${args.sessionId} was not reported on ${provider}: this server has no public address for the session link.`);
  }
}
