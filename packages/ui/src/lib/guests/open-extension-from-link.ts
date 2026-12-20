import { resolveProjectContextOwner } from '@/hooks/useProjectContextOwner';
import { getChatsRoot } from '@/lib/chatDirectories';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isMobileWorkspaceOpenerReady, subscribeMobileWorkspaceOpener, uncoverMobileTarget } from '@/lib/mobileWorkspaceTabs';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { spaceProjectDirectoryOf } from '@/lib/spaces/spaces-store';
import { pluginModeFromId } from '@/lib/surfaces/modes';
import { afterDelay } from '@/lib/timing/afterDelay';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getAttachedSessionDirectory } from '@/sync/session-worktree-contract';
import { useSessionWorktreeStore } from '@/sync/session-worktree-store';

import { isGuestActive } from './capabilities.ts';
import { isGuestExtensionId } from './extension-id.ts';
import { isGuestInFolders, toGuestScopePaths } from './folders.ts';
import { loadGuestCatalog } from './load-catalog.ts';
import { openGuestSurface } from './open-surface.ts';
import { hasActiveDirtyGuestPage, requestGuestPageLeave, type GuestPageLeaveDecision } from './page-dirty.ts';
import { mayGuestShowOnPhone, phoneGuestPanelModes } from './phone.ts';
import { useGuestsStore } from './store.ts';
import type { InstalledGuest } from './types.ts';

type ExtensionTargetSurface =
  | { kind: 'page' }
  | { kind: 'panel'; directory: string | null };

const LINK_READY_WAIT_MS = 10_000;

const activeDirectory = (): string | null => {
  const { currentSessionId, currentSessionDirectory, newSessionDraft } = useSessionUIStore.getState();
  if (currentSessionId) {
    if (currentSessionDirectory) return currentSessionDirectory;
    const attachment = useSessionWorktreeStore.getState().attachments.get(currentSessionId);
    const attachedDir = getAttachedSessionDirectory(attachment);
    if (attachedDir) return attachedDir;
  }
  if (newSessionDraft.open) {
    const draftDir = newSessionDraft.bootstrapPendingDirectory || newSessionDraft.directoryOverride;
    if (draftDir) return draftDir;
    if (newSessionDraft.target === 'chat') {
      const chatDir = newSessionDraft.preparedChatDirectory ?? getChatsRoot();
      if (chatDir) return chatDir;
    }
  }
  const current = useDirectoryStore.getState().currentDirectory;
  if (current) return current;
  const { projects, activeProjectId } = useProjectsStore.getState();
  return projects.find((project) => project.id === activeProjectId)?.path ?? projects[0]?.path ?? null;
};

const scopePathsFor = (directory: string): readonly string[] => {
  const { projects, activeProjectId } = useProjectsStore.getState();
  const { availableWorktreesByProject, newSessionDraft } = useSessionUIStore.getState();
  const owner = resolveProjectContextOwner({
    projects,
    activeProjectId,
    directory,
    worktreesByProject: availableWorktreesByProject,
    chatDraftOpen: newSessionDraft.open,
    chatDraftTarget: newSessionDraft.target,
    chatsRoot: getChatsRoot(),
  });
  return toGuestScopePaths([directory, owner?.path, spaceProjectDirectoryOf(directory)]);
};

const needsDirectoryScope = (guest: InstalledGuest): boolean => (
  Boolean(guest.folders?.length) || (!isMobileSurfaceRuntime() && !guest.pageEntry && Boolean(guest.entry))
);

const isDirectoryScopePending = (guest: InstalledGuest): boolean => {
  if (!needsDirectoryScope(guest) || activeDirectory() !== null) return false;
  const { hasServerSnapshot, serverSnapshotFailed } = useProjectsStore.getState();
  return !hasServerSnapshot && !serverSnapshotFailed;
};

const isMobilePanelOpenerPending = (guest: InstalledGuest): boolean => (
  isMobileSurfaceRuntime()
  && !mayGuestShowOnPhone(guest, 'page')
  && mayGuestShowOnPhone(guest, 'panel')
  && !isMobileWorkspaceOpenerReady()
);

const waitForTargetReadiness = (guest: InstalledGuest, isCurrentRuntime: () => boolean, timeoutMs: number): Promise<void> => {
  const stillPending = () => (
    isCurrentRuntime() && (isDirectoryScopePending(guest) || isMobilePanelOpenerPending(guest))
  );
  if (!stillPending() || timeoutMs <= 0) return Promise.resolve();

  return new Promise((resolve) => {
    let settled = false;
    const unsubscribers: Array<() => void> = [];
    const finish = () => {
      if (settled) return;
      settled = true;
      for (const unsub of unsubscribers) unsub();
      resolve();
    };
    const check = () => {
      if (!stillPending()) finish();
    };
    unsubscribers.push(subscribeRuntimeEndpointChanged(finish));
    unsubscribers.push(subscribeMobileWorkspaceOpener(check));
    unsubscribers.push(useProjectsStore.subscribe(check));
    unsubscribers.push(useDirectoryStore.subscribe(check));
    unsubscribers.push(useSessionUIStore.subscribe(check));
    unsubscribers.push(afterDelay(timeoutMs, finish));
    check();
  });
};

const resolveTargetSurface = (guest: InstalledGuest): ExtensionTargetSurface | null => {
  const mobile = isMobileSurfaceRuntime();
  if (guest.pageEntry && useUIStore.getState().openGuestPageId === guest.id && (!mobile || mayGuestShowOnPhone(guest, 'page'))) {
    return { kind: 'page' };
  }

  const directory = activeDirectory();
  const scope = directory ? scopePathsFor(directory) : [];
  if (!isGuestInFolders(guest, scope)) return null;

  if (mobile) {
    if (mayGuestShowOnPhone(guest, 'page')) return { kind: 'page' };
    if (phoneGuestPanelModes([guest]).length > 0 && isMobileWorkspaceOpenerReady()) return { kind: 'panel', directory: null };
    return null;
  }

  if (guest.pageEntry) return { kind: 'page' };
  if (guest.entry && directory) return { kind: 'panel', directory };
  return null;
};

type ExtensionLinkOptions = {
  isCurrentRuntime?: (() => boolean) | undefined;
  waitTimeoutMs?: number | undefined;
};

type ResolvedExtension = { guest: InstalledGuest; target: ExtensionTargetSurface };

const activeGuest = (guestId: string, isCurrentRuntime: () => boolean): InstalledGuest | null => {
  const catalog = useGuestsStore.getState();
  if (!isCurrentRuntime() || catalog.runtimeKey !== getRuntimeKey() || catalog.status !== 'ready') return null;
  const guest = catalog.guests.find((entry) => entry.id === guestId);
  return guest && isGuestActive(guest) ? guest : null;
};

const currentExtension = (guestId: string, isCurrentRuntime: () => boolean): ResolvedExtension | null => {
  const guest = activeGuest(guestId, isCurrentRuntime);
  const target = guest && resolveTargetSurface(guest);
  return guest && target ? { guest, target } : null;
};

const readyGuest = async (guestId: string, isCurrentRuntime: () => boolean, waitTimeoutMs: number): Promise<InstalledGuest | null> => {
  if (!isGuestExtensionId(guestId) || isVSCodeRuntime() || !isCurrentRuntime()) return null;
  const { runtimeKey, status } = useGuestsStore.getState();
  if (runtimeKey !== getRuntimeKey() || status !== 'ready') await loadGuestCatalog();
  const guest = activeGuest(guestId, isCurrentRuntime);
  if (!guest) return null;
  await waitForTargetReadiness(guest, isCurrentRuntime, waitTimeoutMs);
  return activeGuest(guestId, isCurrentRuntime);
};

const leavesDirtyPage = ({ guest, target }: ResolvedExtension): boolean => (
  hasActiveDirtyGuestPage()
  && useUIStore.getState().openGuestPageId !== guest.id
  && (target.kind === 'page' || isMobileSurfaceRuntime())
);

export const extensionLinkLeavesDirtyPage = async (
  rawGuestId: string,
  { isCurrentRuntime = captureRuntimeInstance(), waitTimeoutMs = LINK_READY_WAIT_MS }: ExtensionLinkOptions = {},
): Promise<boolean> => {
  const guestId = rawGuestId.trim();
  if (!await readyGuest(guestId, isCurrentRuntime, waitTimeoutMs)) return false;
  const resolved = currentExtension(guestId, isCurrentRuntime);
  return resolved !== null && leavesDirtyPage(resolved);
};

const needsChatDraftDirectory = (guest: InstalledGuest): boolean => {
  if (isMobileSurfaceRuntime() || guest.pageEntry || !guest.entry) return false;
  const { currentSessionId, newSessionDraft } = useSessionUIStore.getState();
  return !currentSessionId && newSessionDraft.open && newSessionDraft.target === 'chat'
    && !newSessionDraft.preparedChatDirectory && !newSessionDraft.bootstrapPendingDirectory && !newSessionDraft.directoryOverride;
};

export const openExtensionFromLink = async (
  rawGuestId: string,
  { isCurrentRuntime = captureRuntimeInstance(), waitTimeoutMs = LINK_READY_WAIT_MS, leaveDecision: givenDecision }:
    ExtensionLinkOptions & { leaveDecision?: GuestPageLeaveDecision | undefined } = {},
): Promise<boolean> => {
  const guestId = rawGuestId.trim();
  const ready = await readyGuest(guestId, isCurrentRuntime, waitTimeoutMs);
  if (!ready) return false;

  if (needsChatDraftDirectory(ready)) {
    if (activeDirectory() !== null && !resolveTargetSurface(ready)) return false;
    await useSessionUIStore.getState().prepareChatDraftDirectory().catch(() => null);
  }

  let resolved = currentExtension(guestId, isCurrentRuntime);
  if (!resolved) return false;

  let leaveDecision = givenDecision;
  if (!leaveDecision && leavesDirtyPage(resolved)) {
    leaveDecision = await requestGuestPageLeave();
    resolved = currentExtension(guestId, isCurrentRuntime);
  }
  if (!resolved || leaveDecision?.allowed === false) return false;

  const { target } = resolved;
  const mobile = isMobileSurfaceRuntime();
  if (target.kind === 'page' || mobile) {
    const pageId = target.kind === 'page' ? guestId : null;
    const showPage = () => useUIStore.getState().setOpenGuestPage(pageId);
    if (leaveDecision) leaveDecision.run(showPage);
    else showPage();
    if (useUIStore.getState().openGuestPageId !== pageId) return false;
  }
  if (target.kind === 'panel'
    && !openGuestSurface({ mode: pluginModeFromId(guestId), directory: target.directory, supported: true }).ok) return false;

  const ui = useUIStore.getState();
  if (ui.isSettingsDialogOpen) ui.setSettingsDialogOpen(false);
  if (mobile) uncoverMobileTarget(target.kind === 'page' ? 'page' : 'workspace');
  return true;
};
