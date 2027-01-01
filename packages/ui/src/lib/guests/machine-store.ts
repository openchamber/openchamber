import React from 'react';
import { create } from 'zustand';

import { formatMessage, useI18nStore } from '@/lib/i18n';
import { machinePathOf, nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark, useNodesStore } from '@/lib/locations/nodes-store';
import { isVSCodeRuntime } from '@/lib/desktop';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { captureRuntimeInstance, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import type { ContextSurfaceDescriptor } from '@/lib/surfaces/registry';
import { machinePluginMode, machinePluginOf, pluginIdFromMode, pluginModeFromId, type PluginContextPanelMode } from '@/lib/surfaces/modes';

import { isGuestActive } from './capabilities.ts';
import { isGuestInFolders, machineOfScope, useGuestScopeStore } from './folders.ts';
import { resolveGuestIconName, isGuestPackageSvgIcon } from './icon.ts';
import { fetchMachineGuests, loadMachineGuestIcon } from './machine-client.ts';
import { useGuestsStore } from './store.ts';
import type { InstalledGuest } from './types.ts';

export type MachineGuest = InstalledGuest & { icons?: Readonly<Record<string, string>> };

const NO_GUESTS: readonly MachineGuest[] = [];

type MachineList = { guests: readonly MachineGuest[] | null; readable: boolean };

type MachineGuestsState = { byNode: ReadonlyMap<string, MachineList> };

const currentGuests = (list: MachineList | undefined): readonly MachineGuest[] => (list?.readable ? list.guests : null) ?? NO_GUESTS;

const useMachineGuestsStore = create<MachineGuestsState>(() => ({ byNode: new Map() }));

subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
  if (runtimeKey !== previousRuntimeKey) useMachineGuestsStore.setState({ byNode: new Map() });
});

const listMachineGuests = (nodeId: string, read: readonly MachineGuest[] | null): void => {
  const { byNode } = useMachineGuestsStore.getState();
  const before = byNode.get(nodeId);
  const known = before?.guests ?? null;
  const guests = read === null || JSON.stringify(read) === JSON.stringify(known) ? known : read;
  const readable = read !== null;
  if (before?.guests !== guests || before.readable !== readable) useMachineGuestsStore.setState({ byNode: new Map(byNode).set(nodeId, { guests, readable }) });
};

export const machineIconSrc = (guest: MachineGuest, name: string): string | undefined => (isGuestPackageSvgIcon(name) ? guest.icons?.[name] : undefined);

const isSamePackage = (a: InstalledGuest, b: InstalledGuest | undefined): boolean => a.id === b?.id && a.version === b.version && a.revision === b.revision;

const loadIcons = async (nodeId: string, guest: InstalledGuest, names: readonly string[]): Promise<void> => {
  const isCurrent = captureRuntimeInstance();
  const read = await Promise.all(names.map(async (name) => ({ name, src: await loadMachineGuestIcon(nodeId, guest.id, name).catch(() => undefined) })));
  const icons = Object.fromEntries(read.flatMap(({ name, src }) => (src ? [[name, src]] : [])));
  const list = useMachineGuestsStore.getState().byNode.get(nodeId);
  if (!isCurrent() || !list?.readable) return;
  listMachineGuests(nodeId, currentGuests(list).map((entry) => (isSamePackage(entry, guest) ? { ...entry, icons: { ...entry.icons, ...icons } } : entry)));
};

const iconNamesOf = (guest: InstalledGuest): string[] => (
  [...new Set([guest.icon, ...(guest.tools ?? []).flatMap((tool) => tool.icon ?? []), ...(guest.actions ?? []).flatMap((action) => action.icon ?? [])])].filter(isGuestPackageSvgIcon)
);

const showMachineGuests = (nodeId: string, guests: readonly InstalledGuest[]): void => {
  const known = new Map(useMachineGuestsStore.getState().byNode.get(nodeId)?.guests?.map((guest) => [guest.id, guest]));
  const listed: MachineGuest[] = guests.map((guest) => {
    const before = known.get(guest.id);
    const icons = before?.icons ?? {};
    const next = { ...guest, icons: Object.fromEntries(iconNamesOf(guest).flatMap((name) => (icons[name] ? [[name, icons[name]]] : []))) };
    return before && JSON.stringify(before) === JSON.stringify(next) ? before : next;
  });
  listMachineGuests(nodeId, listed);
  for (const guest of listed) {
    const samePackage = isSamePackage(guest, known.get(guest.id));
    const missing = iconNamesOf(guest).filter((name) => !samePackage || !guest.icons?.[name]);
    if (missing.length > 0) void loadIcons(nodeId, guest, missing);
  }
};

const reading = new Map<string, { again: boolean }>();
const reads = new Map<string, number>();

export const machineGuestReads = (nodeId: string): number => reads.get(nodeId) ?? 0;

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
    const isCurrent = captureRuntimeInstance();
    const guests = await fetchMachineGuests(nodeId).catch(() => null);
    if (!isCurrent()) continue;
    if (!guests) {
      listMachineGuests(nodeId, null);
      continue;
    }
    reads.set(nodeId, machineGuestReads(nodeId) + 1);
    showMachineGuests(nodeId, guests);
  }
  reading.delete(nodeId);
};

const watches = new Map<string, { watchers: number; stop: () => void }>();

export const watchMachineGuests = (nodeId: string): (() => void) => {
  const watch = watches.get(nodeId) ?? {
    watchers: 0,
    stop: subscribeOpenchamberEvents((event) => {
      const ofMachine = event.type === 'node-guests-changed' || event.type === 'node-queue-stream';
      if (event.type === 'event-stream-ready' || (ofMachine && event.nodeId === nodeId)) void readMachineGuests(nodeId);
    }),
  };
  if (watch.watchers === 0) void readMachineGuests(nodeId);
  watch.watchers += 1;
  watches.set(nodeId, watch);
  return () => {
    watch.watchers -= 1;
    if (watch.watchers > 0) return;
    watch.stop();
    watches.delete(nodeId);
  };
};

export const useMachineGuestsWatch = (nodeId: string | null): void => {
  const online = useNodesStore((state) => nodeId !== null && state.nodes.get(nodeId)?.reach === 'online');
  React.useEffect(() => (nodeId && online && !isVSCodeRuntime() ? watchMachineGuests(nodeId) : undefined), [nodeId, online]);
};

export const useMachineGuestsSync = (): void => {
  useMachineGuestsWatch(useGuestScopeStore((state) => machineOfScope(state.paths)));
};

const useMachineGuests = (nodeId: string | null): readonly MachineGuest[] | null | undefined => (
  useMachineGuestsStore((state) => (nodeId ? state.byNode.get(nodeId)?.guests : undefined))
);

export const useBlockGuests = (nodeId: string | null, enabled = true): readonly InstalledGuest[] | null | undefined => {
  const machine = enabled ? nodeId : null;
  useMachineGuestsWatch(machine);
  const unpaired = useNodesStore((state) => machine !== null && state.loaded && !state.nodes.has(machine));
  const own = useGuestsStore((state) => enabled && !machine ? state.guests : undefined);
  const remote = useMachineGuests(machine);
  if (unpaired) return NO_GUESTS;
  return machine ? remote : own;
};

const guestsInMachineScope = (byNode: MachineGuestsState['byNode'], paths: readonly string[], panelsOnly = true): readonly MachineGuest[] => {
  const nodeId = machineOfScope(paths);
  if (nodeId === null) return NO_GUESTS;
  const machinePaths = paths.filter((path) => nodeIdOfLocation(path) === nodeId).map(machinePathOf);
  return currentGuests(byNode.get(nodeId)).filter((guest) => (!panelsOnly || guest.entry) && isGuestActive(guest) && isGuestInFolders(guest, machinePaths));
};

const isMachineGuestShown = (mode: string, byNode: MachineGuestsState['byNode'], paths: readonly string[]): boolean => {
  const target = machinePluginOf(mode);
  return target !== null && target.nodeId === machineOfScope(paths)
    && guestsInMachineScope(byNode, paths).some((guest) => guest.id === target.guestId);
};

export const useMachineGuestShown = (): ((mode: string, scopePaths?: readonly string[]) => boolean) => {
  const byNode = useMachineGuestsStore((state) => state.byNode);
  const paths = useGuestScopeStore((state) => state.paths);
  return React.useCallback((mode, scopePaths) => isMachineGuestShown(mode, byNode, scopePaths ?? paths), [byNode, paths]);
};

export const useMachineGuest = (nodeId: string, guestId: string): MachineGuest | null => (
  useMachineGuestsStore((state) => state.byNode.get(nodeId)?.guests?.find((guest) => guest.id === guestId) ?? null)
);

export const machineGuestOfMode = (mode: string): MachineGuest | null => {
  const target = machinePluginOf(mode);
  return target ? currentGuests(useMachineGuestsStore.getState().byNode.get(target.nodeId)).find((guest) => guest.id === target.guestId) ?? null : null;
};

const withMachine = (name: string, machine: string | undefined): string => (machine ? `${name} · ${machine}` : name);

export const machineGuestLabel = (nodeId: string, guestId: string): string => withMachine(
  machineGuestOfMode(machinePluginMode(nodeId, guestId))?.name ?? guestId,
  useNodesStore.getState().nodes.get(nodeId)?.name || formatMessage(useI18nStore.getState().dictionary, 'sessions.sidebar.grouping.machineUnnamed'),
);

export const guestPanelLabel = (mode: PluginContextPanelMode): string | null => {
  const nodeId = machinePluginOf(mode)?.nodeId;
  if (!nodeId) return useGuestsStore.getState().guests.find((guest) => guest.id === pluginIdFromMode(mode))?.name ?? null;
  const guest = machineGuestOfMode(mode);
  return guest ? withMachine(guest.name, useNodesStore.getState().nodes.get(nodeId)?.name) : null;
};

export const useMachineGuestsInScope = (scope?: readonly string[], panelsOnly = true): { nodeId: string | null; guests: readonly MachineGuest[] } => {
  const byNode = useMachineGuestsStore((state) => state.byNode);
  const openPaths = useGuestScopeStore((state) => state.paths);
  const paths = scope ?? openPaths;
  return React.useMemo(() => ({ nodeId: machineOfScope(paths), guests: guestsInMachineScope(byNode, paths, panelsOnly) }), [byNode, paths, panelsOnly]);
};

const NO_SURFACES: ContextSurfaceDescriptor[] = [];

const toMachineSurfaces = (nodeId: string | null, guests: readonly MachineGuest[], machine: string | undefined): ContextSurfaceDescriptor[] => (
  nodeId === null ? NO_SURFACES : guests.map((guest) => {
    const mode = machinePluginMode(nodeId, guest.id);
    return {
      id: mode,
      mode,
      icon: resolveGuestIconName(guest.icon),
      iconSrc: machineIconSrc(guest, guest.icon),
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

const renamed = new WeakMap<readonly MachineGuest[], readonly MachineGuest[]>();

const inWindow = (nodeId: string, guests: readonly MachineGuest[]): readonly MachineGuest[] => {
  const known = renamed.get(guests);
  if (known) return known;
  const named = guests.map((guest) => ({ ...guest, id: pluginIdFromMode(machinePluginMode(nodeId, guest.id)) }));
  renamed.set(guests, named);
  return named;
};

export const guestsOn = (nodeId: string | null): readonly MachineGuest[] => (
  nodeId === null ? useGuestsStore.getState().guests : inWindow(nodeId, useMachineGuestsStore.getState().byNode.get(nodeId)?.guests ?? NO_GUESTS)
);

export const guestsNamedOn = ({ id, name }: { id: string; name: string }): MachineGuest[] => (
  guestsOn(id).map((guest) => ({ ...guest, name: withMachine(guest.name, name) }))
);

export const useGuestsOn = (nodeId: string | null): readonly MachineGuest[] => {
  const here = useGuestsStore((state) => (nodeId === null ? state.guests : NO_GUESTS));
  const there = useMachineGuests(nodeId);
  return nodeId === null ? here : inWindow(nodeId, there ?? NO_GUESTS);
};

export const isMachineListed = (nodeId: string): boolean => Boolean(useMachineGuestsStore.getState().byNode.get(nodeId)?.guests);

export const machineOfGuest = (id: string): string | null => machinePluginOf(pluginModeFromId(id))?.nodeId ?? null;

export const machineGuestTargetOfProvider = (providerId: string, directory: string | null | undefined): { nodeId: string; guestId: string } | null => {
  const explicit = machinePluginOf(pluginModeFromId(providerId));
  if (explicit) return explicit;
  const nodeId = nodeIdOfLocation(directory);
  if (!nodeId || providerId.includes(':')) return null;
  return { nodeId, guestId: providerId };
};

export const guestInWindow = (id: string): MachineGuest | undefined => guestsOn(machineOfGuest(id)).find((guest) => guest.id === id);

export const useGuestInWindow = (id: string): MachineGuest | undefined => useGuestsOn(machineOfGuest(id)).find((guest) => guest.id === id);

export const subscribeGuests = (listener: () => void): (() => void) => {
  const stops = [useGuestsStore.subscribe(listener), useMachineGuestsStore.subscribe(listener)];
  return () => { for (const stop of stops) stop(); };
};
