import React from 'react';
import { create } from 'zustand';

import { machinePathOf, nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark, useNodesStore } from '@/lib/locations/nodes-store';
import { isVSCodeRuntime } from '@/lib/desktop';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import type { ContextSurfaceDescriptor } from '@/lib/surfaces/registry';
import { machinePluginMode, machinePluginOf, pluginIdFromMode, type PluginContextPanelMode } from '@/lib/surfaces/modes';

import { isGuestActive } from './capabilities.ts';
import { isGuestInFolders, machineOfScope, useGuestScopeStore } from './folders.ts';
import { resolveGuestIconName, isGuestPackageSvgIcon } from './icon.ts';
import { fetchMachineGuests, loadMachineGuestIcon } from './machine-client.ts';
import { useGuestsStore } from './store.ts';
import type { InstalledGuest } from './types.ts';

type MachineGuest = InstalledGuest & { iconSrc?: string };

const NO_GUESTS: readonly MachineGuest[] = [];

type MachineGuestsState = { byNode: ReadonlyMap<string, readonly MachineGuest[]> };

const useMachineGuestsStore = create<MachineGuestsState>(() => ({ byNode: new Map() }));

subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
  if (runtimeKey !== previousRuntimeKey) useMachineGuestsStore.setState({ byNode: new Map() });
});

const listMachineGuests = (nodeId: string, guests: readonly MachineGuest[]): void => {
  const { byNode } = useMachineGuestsStore.getState();
  if (JSON.stringify(byNode.get(nodeId)) !== JSON.stringify(guests)) useMachineGuestsStore.setState({ byNode: new Map(byNode).set(nodeId, guests) });
};

const loadIcon = async (nodeId: string, guest: MachineGuest): Promise<void> => {
  const runtimeKey = getRuntimeKey();
  const iconSrc = await loadMachineGuestIcon(nodeId, guest.id, guest.icon).catch(() => undefined);
  if (!iconSrc || getRuntimeKey() !== runtimeKey) return;
  listMachineGuests(nodeId, (useMachineGuestsStore.getState().byNode.get(nodeId) ?? []).map((entry) => (entry.id === guest.id ? { ...entry, iconSrc } : entry)));
};

const showMachineGuests = (nodeId: string, guests: readonly InstalledGuest[]): void => {
  const known = new Map(useMachineGuestsStore.getState().byNode.get(nodeId)?.map((guest) => [guest.id, guest]));
  const listed: MachineGuest[] = guests.map((guest) => ({ ...guest, iconSrc: known.get(guest.id)?.iconSrc }));
  listMachineGuests(nodeId, listed);
  for (const guest of listed) {
    const before = known.get(guest.id);
    const sameIcon = guest.iconSrc && before?.icon === guest.icon && before.version === guest.version && before.revision === guest.revision;
    if (!sameIcon && isGuestPackageSvgIcon(guest.icon)) void loadIcon(nodeId, guest);
  }
};

const reading = new Map<string, { again: boolean }>();

const readMachineGuests = async (nodeId: string): Promise<void> => {
  const running = reading.get(nodeId);
  if (running) {
    running.again = true;
    return;
  }
  const read = { again: true };
  reading.set(nodeId, read);
  while (read.again) {
    read.again = false;
    const runtimeKey = getRuntimeKey();
    const guests = await fetchMachineGuests(nodeId).catch(() => null);
    if (getRuntimeKey() !== runtimeKey) continue;
    showMachineGuests(nodeId, guests ?? NO_GUESTS);
  }
  reading.delete(nodeId);
};

export const useMachineGuestsSync = (): void => {
  const nodeId = useGuestScopeStore((state) => machineOfScope(state.paths));
  const reach = useNodeMark(nodeId)?.reach;
  React.useEffect(() => {
    if (!nodeId || reach !== 'online' || isVSCodeRuntime()) return;
    void readMachineGuests(nodeId);
    return subscribeOpenchamberEvents((event) => {
      const ofMachine = event.type === 'node-guests-changed' || event.type === 'node-queue-stream';
      if (event.type === 'event-stream-ready' || (ofMachine && event.nodeId === nodeId)) void readMachineGuests(nodeId);
    });
  }, [nodeId, reach]);
};

const guestsInMachineScope = (byNode: MachineGuestsState['byNode'], paths: readonly string[]): readonly MachineGuest[] => {
  const nodeId = machineOfScope(paths);
  if (nodeId === null) return NO_GUESTS;
  const machinePaths = paths.filter((path) => nodeIdOfLocation(path) === nodeId).map(machinePathOf);
  return (byNode.get(nodeId) ?? NO_GUESTS).filter((guest) => isGuestActive(guest) && isGuestInFolders(guest, machinePaths));
};

const isMachineGuestShown = (mode: string, byNode: MachineGuestsState['byNode'], paths: readonly string[]): boolean => {
  const target = machinePluginOf(mode);
  return target !== null && target.nodeId === machineOfScope(paths)
    && guestsInMachineScope(byNode, paths).some((guest) => guest.id === target.guestId);
};

export const useMachineGuestShown = (): ((mode: string) => boolean) => {
  const byNode = useMachineGuestsStore((state) => state.byNode);
  const paths = useGuestScopeStore((state) => state.paths);
  return React.useCallback((mode) => isMachineGuestShown(mode, byNode, paths), [byNode, paths]);
};

export const useMachineGuest = (nodeId: string, guestId: string): MachineGuest | null => (
  useMachineGuestsStore((state) => state.byNode.get(nodeId)?.find((guest) => guest.id === guestId) ?? null)
);

export const machineGuestOfMode = (mode: string): MachineGuest | null => {
  const target = machinePluginOf(mode);
  return target ? useMachineGuestsStore.getState().byNode.get(target.nodeId)?.find((guest) => guest.id === target.guestId) ?? null : null;
};

const withMachine = (name: string, machine: string | undefined): string => (machine ? `${name} · ${machine}` : name);

export const guestPanelLabel = (mode: PluginContextPanelMode): string | null => {
  const nodeId = machinePluginOf(mode)?.nodeId;
  if (!nodeId) return useGuestsStore.getState().guests.find((guest) => guest.id === pluginIdFromMode(mode))?.name ?? null;
  const guest = machineGuestOfMode(mode);
  return guest ? withMachine(guest.name, useNodesStore.getState().nodes.get(nodeId)?.name) : null;
};

export const useMachineGuestsInScope = (): { nodeId: string | null; guests: readonly MachineGuest[] } => {
  const byNode = useMachineGuestsStore((state) => state.byNode);
  const paths = useGuestScopeStore((state) => state.paths);
  return React.useMemo(() => ({ nodeId: machineOfScope(paths), guests: guestsInMachineScope(byNode, paths) }), [byNode, paths]);
};

const NO_SURFACES: ContextSurfaceDescriptor[] = [];

const toMachineSurfaces = (nodeId: string | null, guests: readonly MachineGuest[], machine: string | undefined): ContextSurfaceDescriptor[] => (
  nodeId === null ? NO_SURFACES : guests.map((guest) => {
    const mode = machinePluginMode(nodeId, guest.id);
    return {
      id: mode,
      mode,
      icon: resolveGuestIconName(guest.icon),
      iconSrc: guest.iconSrc,
      label: withMachine(guest.name, machine),
      labelKey: 'contextRail.surface.plugin',
      descriptionKey: 'contextRail.surface.plugin.description',
      availability: 'always',
    } satisfies ContextSurfaceDescriptor;
  })
);

export const machineGuestSurfacesInScope = (): ContextSurfaceDescriptor[] => {
  const paths = useGuestScopeStore.getState().paths;
  const nodeId = machineOfScope(paths);
  return toMachineSurfaces(
    nodeId,
    guestsInMachineScope(useMachineGuestsStore.getState().byNode, paths),
    nodeId ? useNodesStore.getState().nodes.get(nodeId)?.name : undefined,
  );
};

export const useMachineGuestSurfaces = (): ContextSurfaceDescriptor[] => {
  const { nodeId, guests } = useMachineGuestsInScope();
  const machine = useNodeMark(nodeId)?.name;
  return React.useMemo(() => toMachineSurfaces(nodeId, guests, machine), [guests, machine, nodeId]);
};
