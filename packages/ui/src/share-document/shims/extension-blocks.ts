import { NO_EXTENSION_BLOCKS, type ChatExtensionBlocks } from '@/components/chat/uiBlocks/catalog';

const NONE: ChatExtensionBlocks = { blocks: NO_EXTENSION_BLOCKS, unread: null };

export const useExtensionBlocks = (): ChatExtensionBlocks => NONE;
