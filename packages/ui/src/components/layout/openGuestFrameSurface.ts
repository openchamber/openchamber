import type { OpenSurfaceOptions } from '@openchamber/sdk';
import { resolveEffectiveDirectory, useVisibleDirectory } from '@/hooks/useEffectiveDirectory';
import { openGuestSurfaceInContextWindow } from '@/lib/contextWindow/owner';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isGuestInFolders, useGuestScopeStore } from '@/lib/guests/folders';
import { guestPanelInstallationKey } from '@/lib/guests/item-store';
import { openGuestPanelItem, openGuestSurface, type GuestOpenSurfaceResult } from '@/lib/guests/open-surface';
import type { InstalledGuest } from '@/lib/guests/types';
import { isMiniChatWindow } from '@/lib/miniChatWindow';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { pluginModeFromId, type ContextPanelMode } from '@/lib/surfaces/modes';
import { zoneOfMode, type ContextZonePlacement } from '@/lib/workspace/zones';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';
import { isZoneCoveredByPage, useRightSlotStore } from './rightSlot';

type FrameSurfaceView = {
  visibleDirectory: string | undefined;
  detached: boolean;
  chatCovered: boolean;
  zones: ContextZonePlacement;
};

const viewRefusal = (mode: ContextPanelMode, directory: string | null, view: FrameSurfaceView): string | null => {
  if (directory && normalizeContextPanelDirectoryKey(directory) !== normalizeContextPanelDirectoryKey(view.visibleDirectory ?? '')) {
    return 'The requested panel belongs to a chat or project outside the current view.';
  }
  if (directory && view.detached) return null;
  return !isMobileSurfaceRuntime() && isZoneCoveredByPage(zoneOfMode(view.zones, mode), view.chatCovered)
    ? 'The current page covers the requested panel.'
    : null;
};

export const useFrameSurfaceInView = (mode: ContextPanelMode, directory: string | null): boolean => {
  const visibleDirectory = useVisibleDirectory();
  const detached = useContextWindowStore((state) => state.detached);
  const chatCovered = useRightSlotStore((state) => state.chatCovered);
  const zones = useUIStore((state) => state.contextSurfaceZones);
  return viewRefusal(mode, directory, { visibleDirectory, detached, chatCovered, zones }) === null;
};

export const openGuestFrameSurface = (
  mode: ContextPanelMode,
  directory: string | null,
  guest: InstalledGuest,
  options?: OpenSurfaceOptions,
): GuestOpenSurfaceResult | Promise<GuestOpenSurfaceResult> => {
  const supported = !isVSCodeRuntime() && !(options && isMiniChatWindow());
  if (!options || !supported) return openGuestSurface({ mode, directory, supported });
  if (options.item !== undefined) {
    if (mode !== pluginModeFromId(guest.id)) {
      return { ok: false, code: 'HOST_REJECTED', message: 'An extension can only send items to its own panel.' };
    }
    if (!guest.entry || !isGuestInFolders(guest, useGuestScopeStore.getState().paths)) {
      return { ok: false, code: 'UNSUPPORTED', message: 'This extension has no panel here.' };
    }
  }
  const detached = useContextWindowStore.getState().detached;
  const refusal = viewRefusal(mode, directory, {
    visibleDirectory: resolveEffectiveDirectory(),
    detached,
    chatCovered: useRightSlotStore.getState().chatCovered,
    zones: useUIStore.getState().contextSurfaceZones,
  });
  if (refusal) return { ok: false, code: 'UNSUPPORTED', message: refusal };
  if (directory && detached) {
    return openGuestSurfaceInContextWindow(directory, options.tab !== undefined
      ? { tab: options.tab }
      : { guestId: guest.id, item: options.item, installationKey: guestPanelInstallationKey(guest) });
  }
  return options.item === undefined
    ? openGuestSurface({ mode, directory, supported, options })
    : openGuestPanelItem(guest, directory, options.item);
};
