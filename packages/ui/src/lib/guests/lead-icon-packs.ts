import { isVSCodeRuntime } from '@/lib/desktop';
import { builtInLeadIconPack, type LeadIconAsset, type LeadIconPack, type LeadImageSource } from '@/lib/leadIconPack';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';

import { isGuestActive } from './capabilities.ts';
import { loadMachineGuestAsset } from './machine-client.ts';
import { useBlockGuests } from './machine-store.ts';
import { useGuestsStore } from './store.ts';
import type { InstalledGuest } from './types.ts';

const leadImageAt = (guest: InstalledGuest, file: string, nodeId: string | null): LeadImageSource => {
  const path = `/api/guests/${guest.id}/${file.split('/').map(encodeURIComponent).join('/')}`;
  const version = `${guest.version ?? ''}.${guest.revision ?? 0}`;
  const query = new URLSearchParams({ v: version, ...(nodeId && { node: nodeId }) }).toString();
  return nodeId
    ? { path, query, load: () => loadMachineGuestAsset(nodeId, guest.id, file) }
    : { path, query };
};

export const compileLeadIconPacks = (guests: readonly InstalledGuest[], nodeId: string | null): readonly LeadIconPack[] => [
  builtInLeadIconPack,
  ...guests.filter(isGuestActive).flatMap((guest) => (guest.iconPacks ?? []).map((pack): LeadIconPack => {
    const id = `${guest.id}:${pack.id}`;
    const icons = Object.entries(pack.icons).map(([icon, file]): [string, LeadIconAsset] => {
      const details = pack.details && Object.hasOwn(pack.details, icon) ? pack.details[icon] : undefined;
      return [`${id}:${icon}`, {
        kind: 'png',
        src: leadImageAt(guest, file, nodeId),
        details: details === undefined ? undefined : leadImageAt(guest, details, nodeId),
      }];
    });
    return { id, name: pack.name, tint: pack.tint === true, icons: new Map(icons) };
  })),
];

const BUILT_IN_ONLY: readonly LeadIconPack[] = [builtInLeadIconPack];
const compiled = new WeakMap<readonly InstalledGuest[], readonly LeadIconPack[]>();

type LeadIconPacks = { packs: readonly LeadIconPack[]; loading: boolean };

export const useLeadIconPacks = (directory: string): LeadIconPacks => {
  const enabled = !isVSCodeRuntime();
  const nodeId = nodeIdOfLocation(directory);
  const guests = useBlockGuests(nodeId, enabled);
  const localLoading = useGuestsStore((state) => state.status === 'idle' || state.status === 'loading');
  const online = useNodesStore((state) => nodeId !== null && state.nodes.get(nodeId)?.reach === 'online');
  const loading = enabled && (nodeId === null ? localLoading : online && guests === undefined);
  if (!guests || guests.length === 0) return { packs: BUILT_IN_ONLY, loading };
  const packs = compiled.get(guests) ?? compileLeadIconPacks(guests, nodeId);
  compiled.set(guests, packs);
  return { packs, loading };
};
