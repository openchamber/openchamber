import { Transcript, type PartShell } from "openchamber-native";

import { parseUiBlock } from "@/components/chat/uiBlocks/catalog";
import type { ExtensionBlocks } from "@/components/chat/uiBlocks/catalog";
import { loadProgramCheck, replyBlockFences } from "@/components/chat/uiBlocks/taggedBlocks";
import { extensionBlocksFor } from "@/components/chat/uiBlocks/useExtensionBlocks";
import { guestsOn } from "@/lib/guests/machine-store";
import { nodeIdOfLocation } from "@/lib/locations/location";
import type { ToolPart } from "@/lib/opencode/model";

type BlockReader = (text: string) => string;
export type LeadSources = {
  toolPartOf: (part: PartShell) => ToolPart;
  textOf: (partId: string) => string;
  blocks: () => BlockReader | undefined;
};

const readers = new WeakMap<ExtensionBlocks, BlockReader>();
let canReadBlocks = false;

export function leadBlockReader(directory: string | undefined, onReady: () => void): BlockReader | undefined {
  if (!canReadBlocks) {
    void loadProgramCheck().then(() => {
      canReadBlocks = true;
      onReady();
    }).catch((error: Error) => console.warn("[chat] failed to load the UI block parser:", error));
    return undefined;
  }
  const nodeId = nodeIdOfLocation(directory);
  const extensions = extensionBlocksFor(guestsOn(nodeId), nodeId);
  const known = readers.get(extensions);
  if (known) return known;
  const reader = (text: string) => {
    const programs: string[] = [];
    const source = replyBlockFences(text, (program) => {
      const ready = parseUiBlock(program, true, true, extensions).kind === "ready";
      if (ready) programs.push(program);
      return ready;
    });
    return programs.length > 0 ? JSON.stringify({ programs, source }) : "";
  };
  readers.set(extensions, reader);
  return reader;
}

export const leadSources = (toolPartOf: LeadSources["toolPartOf"], directory: () => string | undefined, onReady: () => void): LeadSources => ({
  toolPartOf,
  textOf: (partId) => Transcript.partSource(partId) ?? "",
  blocks: () => leadBlockReader(directory(), onReady),
});
