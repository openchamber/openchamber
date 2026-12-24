import type { Accessor } from "nsh";

import { NO_EXTENSION_BLOCKS } from "@/components/chat/uiBlocks/catalog";
import type { ChatExtensionBlocks } from "@/components/chat/uiBlocks/catalog";
import { extensionBlocksFor } from "@/components/chat/uiBlocks/useExtensionBlocks";
import { useBlockGuests } from "@/lib/guests/machine-store";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { isNodeUnreachable, useNodeMark } from "@/lib/locations/nodes-store";

import { MachineGuestPane } from "../app/guests/machine-guest-pane";
import { t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import type { ExtensionBlockPaneProps } from "./extension-block-frame";
import { PluginPane } from "./plugin-pane";

export function replyExtensionBlocks(directory: Accessor<string>): Accessor<ChatExtensionBlocks> {
  const useCatalog = () => {
    const nodeId = nodeIdOfLocation(directory() || null);
    return { nodeId, guests: useBlockGuests(nodeId), mark: useNodeMark(nodeId) };
  };
  const catalog = useHook(useCatalog);
  return () => {
    const { nodeId, guests, mark } = catalog();
    if (guests) return { blocks: extensionBlocksFor(guests, nodeId), unread: null };
    const unread = isNodeUnreachable(mark)
      ? t("chat.chatInput.machines.unavailableShort", { machine: mark?.name ?? "" })
      : t(guests === undefined ? "common.loading" : "contextPanel.plugin.blockLoadFailed");
    return { blocks: NO_EXTENSION_BLOCKS, unread };
  };
}

export function replyExtensionPane(chat: { directory: string | undefined; sessionId: string | undefined }) {
  return (props: ExtensionBlockPaneProps) => {
    const { nodeId, guestId, mode } = props;
    return nodeId
      ? <MachineGuestPane nodeId={nodeId} guestId={guestId} active block={props.block} onResize={props.onResize}
        pinnedDirectory={chat.directory} pinnedSessionId={chat.sessionId} />
      : <PluginPane mode={mode} surface="block" block={props.block} onResize={props.onResize} pinnedDirectory={chat.directory} pinnedSessionId={chat.sessionId} />;
  };
}
