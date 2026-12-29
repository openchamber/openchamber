import React from 'react';
import { hasGuestPage, resolveAttachMode, type AttachMode } from '@openchamber/sdk';

import type { IconName } from '@/components/icon/icons';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { guestActionEntries, type GuestActionEntry } from '@/lib/guests/actions';
import { isGuestActive } from '@/lib/guests/capabilities';
import { useIsGuestPageDirty } from '@/lib/guests/page-dirty';
import { guestCommandEntries, type GuestCommandEntry } from '@/lib/guests/commands';
import { guestPackageIconSrc, resolveGuestIconName } from '@/lib/guests/icon';
import { enabledGuestSurfaces } from '@/lib/guests/surfaces';
import { guestPanelOpensHere, mayGuestShowOnPhone, phoneGuestPanelModes } from '@/lib/guests/phone';
import { guestsInScope, isGuestInFolders, isGuestTabHidden, toGuestScopePaths, useGuestScopeStore } from '@/lib/guests/folders';
import { machineIconSrc, useMachineGuestShown, useMachineGuestsInScope, useMachineGuestSurfaces } from '@/lib/guests/machine-store';
import { useChatGuestScope } from '@/lib/guests/machine-scope-context';
import { loadGuestCatalog } from '@/lib/guests/load-catalog';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import type { ContextSurfaceDescriptor } from '@/lib/surfaces/registry';
import { isPluginContextPanelMode, machinePluginMode, machinePluginOf, pluginIdFromMode, type PluginContextPanelMode } from '@/lib/surfaces/modes';
import type { ContextPanelDirectoryState, ContextPanelTab } from '@/stores/ui/types';

export type GuestAttachItem = {
  id: string;
  name: string;
  icon: IconName;
  iconSrc?: string;
  mode: AttachMode;
};

const EMPTY_ACTIONS: GuestActionEntry[] = [];
const EMPTY_COMMANDS: GuestCommandEntry[] = [];

type GuestScope = ReadonlyArray<string | null | undefined>;

const useScopedGuests = (scope?: GuestScope, overridePaths?: readonly string[] | null): InstalledGuest[] => {
  const guests = useGuestsStore((state) => state.guests);
  const openScope = useGuestScopeStore((state) => state.paths);
  const ownScope = scope ? toGuestScopePaths(scope).join('\n') : null;
  return React.useMemo(() => {
    if (overridePaths != null) return guests.filter((guest) => isGuestInFolders(guest, overridePaths));
    return ownScope === null
      ? guestsInScope(guests, openScope)
      : guests.filter((guest) => isGuestInFolders(guest, ownScope ? ownScope.split('\n') : []));
  }, [guests, openScope, ownScope, overridePaths]);
};

const useGuestCatalog = (scope?: GuestScope, overridePaths?: readonly string[] | null) => {
  const guests = useScopedGuests(scope, overridePaths);
  const [runtimeKey, setRuntimeKey] = React.useState(getRuntimeKey);

  React.useEffect(() => {
    void loadGuestCatalog();
    return subscribeRuntimeEndpointChanged((detail) => {
      setRuntimeKey(detail.runtimeKey);
      void loadGuestCatalog();
    });
  }, []);

  return { guests, runtimeKey };
};

export const useGuestSurfaces = (): ContextSurfaceDescriptor[] => {
  const { guests, runtimeKey } = useGuestCatalog();
  const machineSurfaces = useMachineGuestSurfaces();

  return React.useMemo(() => {
    return [...enabledGuestSurfaces(guests, getRuntimeUrlResolver().authenticatedAsset), ...machineSurfaces];
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [guests, machineSurfaces, runtimeKey]);
};

export const useGuestPages = () => {
  const guests = useScopedGuests();
  return React.useMemo(() => {
    if (isVSCodeRuntime()) return [];
    const phone = isMobileSurfaceRuntime();
    return guests.filter((guest) => guest.pageEntry && isGuestActive(guest) && (!phone || mayGuestShowOnPhone(guest, 'page')));
  }, [guests]);
};

export const useOpenGuestPage = (openGuestPageId: string | null): InstalledGuest | null => {
  const scopedPages = useGuestPages();
  const allGuests = useGuestsStore((state) => state.guests);
  const dirty = useIsGuestPageDirty(openGuestPageId);
  return React.useMemo(() => {
    if (!openGuestPageId || isVSCodeRuntime()) return null;
    const scoped = scopedPages.find((guest) => guest.id === openGuestPageId);
    if (scoped) return scoped;
    if (!dirty) return null;
    const phone = isMobileSurfaceRuntime();
    const fallback = allGuests.find((guest) => guest.id === openGuestPageId);
    return fallback && fallback.pageEntry && isGuestActive(fallback) && (!phone || mayGuestShowOnPhone(fallback, 'page'))
      ? fallback
      : null;
  }, [allGuests, dirty, openGuestPageId, scopedPages]);
};

const NO_PHONE_PANELS: PluginContextPanelMode[] = [];

export const usePhoneGuestPanelModes = (): PluginContextPanelMode[] => {
  const { nodeId, guests: machineGuests } = useMachineGuestsInScope();
  const machineModes = nodeId && isMobileSurfaceRuntime()
    ? machineGuests.filter((guest) => mayGuestShowOnPhone(guest, 'panel')).map((guest) => machinePluginMode(nodeId, guest.id))
    : NO_PHONE_PANELS;
  const key = [...phoneGuestPanelModes(useScopedGuests()), ...machineModes].join('\n');
  return React.useMemo(() => (key ? key.split('\n').filter(isPluginContextPanelMode) : NO_PHONE_PANELS), [key]);
};

const EMPTY_STATUS_SECTIONS: InstalledGuest[] = [];

export const useGuestStatusSections = (): InstalledGuest[] => {
  const guests = useScopedGuests();
  return React.useMemo(() => {
    if (isVSCodeRuntime()) return EMPTY_STATUS_SECTIONS;
    const sections = guests.filter((guest) => (guest.statusEntry || guest.statusSource) && isGuestActive(guest));
    return sections.length > 0 ? sections : EMPTY_STATUS_SECTIONS;
  }, [guests]);
};

export const useGuestActions = (scope?: GuestScope): GuestActionEntry[] => {
  const chatScope = useChatGuestScope();
  const chatPaths = !scope && chatScope ? chatScope.paths : null;
  const guests = useScopedGuests(scope, chatPaths);
  const paths = React.useMemo(() => (scope ? toGuestScopePaths(scope) : chatPaths ?? undefined), [scope, chatPaths]);
  const machine = useMachineGuestsInScope(paths, false);

  return React.useMemo(() => {
    if (isVSCodeRuntime()) return EMPTY_ACTIONS;
    const { nodeId } = machine;
    const entries = guestActionEntries(nodeId ? machine.guests : guests, getRuntimeUrlResolver().authenticatedAsset)
      .filter((entry) => entry.action.mode === 'background' || guestPanelOpensHere(entry.guest));
    if (nodeId) return entries.map((entry) => ({
      ...entry, nodeId, iconSrc: machineIconSrc(entry.guest, entry.action.icon ?? entry.guest.icon),
    }));
    return entries.length > 0 ? entries : EMPTY_ACTIONS;
  }, [guests, machine]);
};

export const useGuestCommands = (reservedNames: ReadonlySet<string>): GuestCommandEntry[] => {
  const chatScope = useChatGuestScope();
  const chatPaths = chatScope ? chatScope.paths : null;
  const guests = useScopedGuests(undefined, chatPaths);
  const machine = useMachineGuestsInScope(chatPaths ?? undefined, false);

  return React.useMemo(() => {
    if (isVSCodeRuntime()) return EMPTY_COMMANDS;
    const { nodeId } = machine;
    const entries = guestCommandEntries(nodeId ? machine.guests : guests, reservedNames);
    if (nodeId) return entries.map((entry) => ({ ...entry, nodeId }));
    return entries.length > 0 ? entries : EMPTY_COMMANDS;
  }, [guests, machine, reservedNames]);
};

export const useGuestAttachItems = (scope?: GuestScope): GuestAttachItem[] => {
  const { guests, runtimeKey } = useGuestCatalog(scope);

  return React.useMemo(() => {
    if (isVSCodeRuntime()) return [];
    const authenticatedAsset = getRuntimeUrlResolver().authenticatedAsset;
    const items: GuestAttachItem[] = [];
    for (const guest of guests) {
      if (!isGuestActive(guest) || !hasGuestPage({ panel: guest }) || !guestPanelOpensHere(guest)) continue;
      const mode = resolveAttachMode(guest.attach);
      if (!mode) continue;
      items.push({
        id: guest.id,
        name: guest.name,
        icon: resolveGuestIconName(guest.icon),
        iconSrc: guestPackageIconSrc(guest.id, guest.icon, authenticatedAsset),
        mode,
      });
    }
    return items;
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [guests, runtimeKey]);
};

export const useIsGuestTabInScope = (): ((tab: ContextPanelTab) => boolean) => {
  const status = useGuestsStore((state) => state.status);
  const guests = useGuestsStore((state) => state.guests);
  const paths = useGuestScopeStore((state) => state.paths);
  const isMachineGuestShown = useMachineGuestShown();
  return React.useCallback((tab) => {
    if (!isPluginContextPanelMode(tab.mode)) return true;
    const catalog = { loaded: status !== 'idle' && status !== 'loading', guests };
    const tabPaths = tab.targetDirectory ? toGuestScopePaths([tab.targetDirectory]) : paths;
    return machinePluginOf(tab.mode) ? isMachineGuestShown(tab.mode, tabPaths) : !isGuestTabHidden(pluginIdFromMode(tab.mode), catalog, tabPaths);
  }, [guests, isMachineGuestShown, paths, status]);
};

export const useGuestTabsInScope = (panel: ContextPanelDirectoryState | undefined): ContextPanelDirectoryState | undefined => {
  const inScope = useIsGuestTabInScope();
  return React.useMemo(() => {
    if (!panel) return panel;
    const tabs = panel.tabs.filter(inScope);
    return tabs.length === panel.tabs.length ? panel : { ...panel, tabs };
  }, [inScope, panel]);
};
