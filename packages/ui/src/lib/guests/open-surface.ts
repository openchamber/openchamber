import type { GuestItem, HostRequestErrorCode, OpenSurfaceOptions } from '@openchamber/sdk';

import { resolveProjectContextOwner } from '@/hooks/useProjectContextOwner';
import { getChatsRoot } from '@/lib/chatDirectories';
import { openSessionInSidePanel } from '@/components/session/sessionSidePanel';
import type { GuestSideChat, GuestSurfaceOpenRequest } from '@/lib/contextWindow/protocol';
import { contextWindowMatchesRuntime } from '@/lib/contextWindow/runtime';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import { nodeMarkOf, useNodesStore } from '@/lib/locations/nodes-store';
import { machineProjectOfPlace } from '@/lib/locations/useMachineSessionEvidence';
import { requestGuestSessionFocus } from '@/lib/router/messageFocus';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { spaceProjectDirectoryOf } from '@/lib/spaces/spaces-store';
import { isPluginContextPanelMode, machinePluginOf, pluginIdFromMode, pluginModeFromId, type ContextPanelMode } from '@/lib/surfaces/modes';
import { openMobileWorkspace, type MobileWorkspaceRequest } from '@/lib/mobileWorkspaceTabs';
import { isCapacitorApp } from '@/lib/platform';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { afterDelay } from '@/lib/timing/afterDelay';
import { shownContextModes } from '@/lib/workspace/zones';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { selectWorkflowsSurfaceAvailable } from '@/lib/workflows/availability';

import { isGuestActive } from './capabilities.ts';
import { isGuestInFolders, toGuestScopePaths } from './folders.ts';
import { clearGuestPendingItem, guestPanelInstallationKey, guestPanelItemOwner, requestGuestPanelItem, useGuestItemStore } from './item-store.ts';
import { guestInWindow, guestsOn, isMachineListed, machineOfGuest, subscribeGuests } from './machine-store.ts';
import { phoneGuestPanelModes } from './phone.ts';
import { useGuestsStore } from './store.ts';
import type { InstalledGuest } from './types.ts';

export type GuestOpenSurfaceResult =
  | { ok: true }
  | { ok: false; code: HostRequestErrorCode; message: string; superseded?: true };

type OpenGuestSurfaceOptions = {
  mode: ContextPanelMode;
  directory: string | null;
  supported: boolean;
  options?: OpenSurfaceOptions;
  targetDirectory?: string | null;
  targetSessionId?: string | null;
  owner?: string;
};

const isShown = (directory: string, mode: ContextPanelMode): boolean => {
  const state = useUIStore.getState();
  return shownContextModes(state.contextPanelByDirectory[directory], state.contextSurfaceZones).has(mode);
};

const phoneTabFor = (mode: ContextPanelMode): MobileWorkspaceRequest | null => {
  if (isPluginContextPanelMode(mode)) {
    return phoneGuestPanelModes(guestsOn(machinePluginOf(mode)?.nodeId ?? null)).includes(mode) ? { tab: mode } : null;
  }
  switch (mode) {
    case 'diff':
    case 'git':
      return { tab: 'changes' };
    case 'file':
      return { tab: 'files' };
    case 'terminal':
      return { tab: 'terminal' };
    case 'notes':
      return { tab: 'notes' };
    case 'browser':
      return isCapacitorApp() ? { tab: 'preview' } : null;
    default:
      return null;
  }
};

const openGuestSurfaceOnPhone = (mode: ContextPanelMode): GuestOpenSurfaceResult => {
  const request = phoneTabFor(mode);
  if (request && openMobileWorkspace(request)) return { ok: true };
  return { ok: false, code: 'UNSUPPORTED', message: 'That surface does not open on the phone.' };
};

const openGuestSurfaceOnDesktop = (mode: ContextPanelMode, directory: string | null, targetDirectory?: string | null, targetSessionId?: string | null): GuestOpenSurfaceResult => {
  if (mode === 'workflows' && !selectWorkflowsSurfaceAvailable(useUIStore.getState())) {
    return { ok: false, code: 'UNSUPPORTED', message: 'That surface cannot open here.' };
  }
  const key = directory ? normalizeContextPanelDirectoryKey(directory) : '';
  if (!key) return { ok: false, code: 'NO_DIRECTORY', message: 'No chat or project is open.' };
  if (targetDirectory !== undefined || targetSessionId !== undefined) {
    useUIStore.getState().openContextPanelTab(key, {
      mode, targetDirectory: targetDirectory ?? null, targetSessionId: targetSessionId ?? null,
    });
  } else {
    if (isShown(key, mode)) {
      if (isPluginContextPanelMode(mode)) {
        useUIStore.getState().openContextPanelTab(key, { mode, targetDirectory: null, targetSessionId: null }, { recordReturn: false });
      }
    } else {
      useUIStore.getState().openContextSurface(key, mode);
    }
  }
  return isShown(key, mode)
    ? { ok: true }
    : { ok: false, code: 'UNSUPPORTED', message: 'That surface cannot open here.' };
};

const projectKnowledgeOwner = (directory: string | null) => {
  const { projects, activeProjectId } = useProjectsStore.getState();
  const { availableWorktreesByProject, newSessionDraft } = useSessionUIStore.getState();
  return resolveProjectContextOwner({
    projects, activeProjectId, directory, worktreesByProject: availableWorktreesByProject,
    chatDraftOpen: newSessionDraft.open, chatDraftTarget: newSessionDraft.target, chatsRoot: getChatsRoot(),
  });
};

export const openGuestSurface = ({ mode, directory, supported, options, targetDirectory, targetSessionId, owner }: OpenGuestSurfaceOptions): GuestOpenSurfaceResult => {
  if (!supported) return { ok: false, code: 'UNSUPPORTED', message: 'This OpenChamber surface has no side panel.' };
  const mobile = isMobileSurfaceRuntime();
  if (options?.tab !== undefined && (mobile || directory)
    && !projectKnowledgeOwner(useSessionUIStore.getState().currentSessionDirectory)) {
    return { ok: false, code: 'UNSUPPORTED', message: 'Project Knowledge has no tabs here.' };
  }
  const opened = mobile ? openGuestSurfaceOnPhone(mode) : openGuestSurfaceOnDesktop(mode, directory, targetDirectory, targetSessionId);
  if (!opened.ok) return opened;
  if (targetDirectory === undefined && targetSessionId === undefined && isPluginContextPanelMode(mode)) {
    clearGuestPendingItem(pluginIdFromMode(mode));
  }
  if (options?.tab !== undefined) useUIStore.getState().setProjectContextTab(options.tab);
  if (options?.item !== undefined && isPluginContextPanelMode(mode)) {
    useGuestItemStore.getState().setPendingItem(pluginIdFromMode(mode), options.item, owner);
  }
  return opened;
};

export const openGuestSideChat = (
  directory: string, { sessionId, sessionDirectory, title, messageId }: GuestSideChat,
): GuestOpenSurfaceResult => {
  requestGuestSessionFocus(sessionId, messageId, 'side');
  openSessionInSidePanel(sessionId, sessionDirectory, title);
  return isShown(normalizeContextPanelDirectoryKey(directory), 'chat')
    ? { ok: true }
    : { ok: false, code: 'UNSUPPORTED', message: 'The side chat cannot open here.' };
};

export const openGuestPanelItem = (
  guest: InstalledGuest, directory: string | null, item: GuestItem, expiresAt?: number,
): GuestOpenSurfaceResult | Promise<GuestOpenSurfaceResult> => {
  const opened = openGuestSurface({ mode: pluginModeFromId(guest.id), directory, supported: true });
  if (!opened.ok) return opened;
  return requestGuestPanelItem(guest.id, item, guestPanelItemOwner(guest, directory), expiresAt).then((delivery) => {
    if (delivery === 'delivered') return opened;
    return delivery === 'superseded'
      ? { ok: false, code: 'HOST_UNAVAILABLE', message: 'A newer item replaced this one before the panel received it.', superseded: true }
      : { ok: false, code: 'HOST_UNAVAILABLE', message: 'The extension panel did not receive the item.' };
  });
};

const waitForDetachedCatalog = (guestId: string, expiresAt: number): Promise<void> => {
  const nodeId = machineOfGuest(guestId);
  const pending = () => {
    const { status, runtimeKey } = useGuestsStore.getState();
    return runtimeKey !== getRuntimeKey() || status === 'idle' || status === 'loading' || (nodeId !== null && !isMachineListed(nodeId));
  };
  if (!pending() || expiresAt <= Date.now()) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      unsubscribe();
      cancelTimeout();
      resolve();
    };
    const unsubscribe = subscribeGuests(() => { if (!pending()) finish(); });
    const cancelTimeout = afterDelay(expiresAt - Date.now(), finish);
  });
};

const followsRequest = (directory: string, runtimeKey: string): boolean => {
  const { followedDirectory } = useContextWindowStore.getState();
  return Boolean(followedDirectory && contextWindowMatchesRuntime(runtimeKey)
    && normalizeContextPanelDirectoryKey(directory) === normalizeContextPanelDirectoryKey(followedDirectory));
};

export const openDetachedGuestSurface = async (
  { directory, runtimeKey, destination, expiresAt }: GuestSurfaceOpenRequest,
): Promise<GuestOpenSurfaceResult> => {
  if (!followsRequest(directory, runtimeKey)) {
    return { ok: false, code: 'UNSUPPORTED', message: 'The detached panel no longer shows the requested project.' };
  }
  if ('sessionId' in destination) return openGuestSideChat(directory, destination);
  if ('tab' in destination) {
    return openGuestSurface({ mode: 'notes', directory, supported: true, options: { tab: destination.tab } });
  }
  const { guestId, item, installationKey } = destination;
  await waitForDetachedCatalog(guestId, expiresAt);
  if (!followsRequest(directory, runtimeKey)) {
    return { ok: false, code: 'UNSUPPORTED', message: 'The detached panel no longer shows the requested project.' };
  }
  const catalog = useGuestsStore.getState();
  if (Date.now() >= expiresAt || catalog.status !== 'ready' || catalog.runtimeKey !== getRuntimeKey()) {
    return { ok: false, code: 'HOST_UNAVAILABLE', message: 'The detached panel has not loaded its extensions.' };
  }
  const guest = guestInWindow(guestId);
  const machineProject = machineProjectOfPlace(nodeMarkOf(useNodesStore.getState().nodes, directory), null, directory, useGlobalSessionsStore.getState());
  const scope = toGuestScopePaths([directory, projectKnowledgeOwner(directory)?.path, spaceProjectDirectoryOf(directory), machineProject?.directory]);
  if (!guest?.entry || !isGuestActive(guest) || !isGuestInFolders(guest, scope) || guestPanelInstallationKey(guest) !== installationKey) {
    return { ok: false, code: 'UNSUPPORTED', message: 'This extension has no panel in the detached window.' };
  }
  return openGuestPanelItem(guest, directory, item, expiresAt);
};
