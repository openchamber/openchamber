
import type { SpaceEntry } from './spaces-api';
import { isPendingDraftWorktreeRequest } from '@/lib/worktrees/pendingDraftWorktree';
import { getRuntimeKey } from '@/lib/runtime-switch';

const spaceRequests = new Map<string, { spaceId: string; runtimeKey: string }>();
const stoppedRequests = new Set<string>();

export const noteSpaceCreationRequest = (requestId: string, spaceId: string): void => {
  spaceRequests.set(requestId, { spaceId, runtimeKey: getRuntimeKey() });
};

export const forgetSpaceCreationRequest = (requestId: string): void => {
  spaceRequests.delete(requestId);
};

export const resetSpaceCreationRequests = (): void => {
  for (const [requestId, { runtimeKey }] of spaceRequests) if (runtimeKey === getRuntimeKey()) spaceRequests.delete(requestId);
};

export const stopSpaceCreationRequestsForRuntimeSwitch = (): void => {
  for (const requestId of spaceRequests.keys()) {
    if (!isPendingDraftWorktreeRequest(requestId)) continue;
    stoppedRequests.add(requestId);
    spaceRequests.delete(requestId);
  }
};

export const isSpaceCreationRequest = (requestId: string | null | undefined): boolean => Boolean(requestId && spaceRequests.has(requestId));

export const isStoppedSpaceCreationRequest = (requestId: string | null | undefined): boolean => Boolean(requestId && stoppedRequests.has(requestId));

export const spaceOfCreationRequest = (requestId: string | null | undefined): string | null => (requestId ? spaceRequests.get(requestId)?.spaceId ?? null : null);

export type DraftSpaceTarget = { kind: 'preparing' } | { kind: 'unavailable' } | { kind: 'ready'; directory: string };

export const draftSpaceTarget = (requestId: string | null | undefined, journey: ReadonlyMap<string, SpaceEntry> | null): DraftSpaceTarget | null => {
  if (isStoppedSpaceCreationRequest(requestId)) return { kind: 'unavailable' };
  const spaceId = spaceOfCreationRequest(requestId);
  if (!spaceId) return null;
  const entry = journey?.get(spaceId);
  return entry?.state === 'running' && entry.directory ? { kind: 'ready', directory: entry.directory } : { kind: 'preparing' };
};

export const isDraftSpaceWithoutFolder = (draftSpace: DraftSpaceTarget | null): boolean => draftSpace !== null && draftSpace.kind !== 'ready';

export const panelContentDirectory = (draftSpace: DraftSpaceTarget | null, own: string | null | undefined): string | null => (
  draftSpace ? (draftSpace.kind === 'ready' ? draftSpace.directory : null) : own ?? null
);
