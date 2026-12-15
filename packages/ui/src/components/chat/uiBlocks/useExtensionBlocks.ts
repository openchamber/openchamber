import { useChatTranscriptDirectory } from '@/components/chat/chatColumnSession';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isGuestActive } from '@/lib/guests/capabilities';
import { useBlockGuests } from '@/lib/guests/machine-store';
import type { InstalledGuest } from '@/lib/guests/types';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { isNodeUnreachable, useNodeMark } from '@/lib/locations/nodes-store';

import { NO_EXTENSION_BLOCKS, collectExtensionBlocks, type ChatExtensionBlocks, type ExtensionBlocks } from './catalog';

const collected = new WeakMap<readonly InstalledGuest[], { nodeId: string | null; blocks: ExtensionBlocks }>();

export function extensionBlocksFor(guests: readonly InstalledGuest[], nodeId: string | null): ExtensionBlocks {
  if (isVSCodeRuntime()) return NO_EXTENSION_BLOCKS;
  const cached = collected.get(guests);
  if (cached?.nodeId === nodeId) return cached.blocks;
  const blocks = collectExtensionBlocks(guests.flatMap((guest) => (isGuestActive(guest)
    ? (guest.blocks ?? []).map((block) => ({ ...block, nodeId, guestId: guest.id }))
    : [])));
  collected.set(guests, { nodeId, blocks });
  return blocks;
}

export const useExtensionBlocks = (): ChatExtensionBlocks => {
  const { t } = useI18n();
  const nodeId = nodeIdOfLocation(useChatTranscriptDirectory());
  const guests = useBlockGuests(nodeId);
  const mark = useNodeMark(nodeId);
  const blocks = guests ? extensionBlocksFor(guests, nodeId) : NO_EXTENSION_BLOCKS;
  if (guests || isVSCodeRuntime()) return { blocks, unread: null };
  if (isNodeUnreachable(mark)) return { blocks, unread: t('chat.chatInput.machines.unavailableShort', { machine: mark?.name ?? '' }) };
  return { blocks, unread: t(guests === undefined ? 'common.loading' : 'contextPanel.plugin.blockLoadFailed') };
};
