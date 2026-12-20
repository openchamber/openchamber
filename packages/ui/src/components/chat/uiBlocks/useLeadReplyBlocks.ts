import React from 'react';

import { useOnDemandValue } from '@/hooks/useOnDemandComponent';
import { useBlockGuests } from '@/lib/guests/machine-store';
import type { InstalledGuest } from '@/lib/guests/types';
import { nodeIdOfLocation } from '@/lib/locations/location';

import { loadProgramCheck, replyBlockFences } from './taggedBlocks';

const loadBlocks = async () => {
  const [{ parseUiBlock }, { extensionBlocksFor }] = await Promise.all([
    import('./catalog'), import('./useExtensionBlocks'), loadProgramCheck(),
  ]);
  return (guests: readonly InstalledGuest[] | null | undefined, nodeId: string | null) => {
    const extensions = guests ? extensionBlocksFor(guests, nodeId) : undefined;
    return (text: string) => replyBlockFences(text, (source) => parseUiBlock(source, true, true, extensions).kind === 'ready');
  };
};
const keepPages = () => undefined;

export function useLeadReplyBlocks(needed: boolean, directory: string | undefined) {
  const reader = useOnDemandValue(needed, loadBlocks, keepPages);
  const nodeId = needed ? nodeIdOfLocation(directory) : null;
  const guests = useBlockGuests(nodeId, needed);
  return React.useMemo(() => needed ? reader?.(guests, nodeId) : undefined, [needed, guests, nodeId, reader]);
}
