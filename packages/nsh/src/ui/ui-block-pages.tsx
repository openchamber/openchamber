import { computed, context } from "nsh";
import type { Accessor } from "nsh";
import { z } from "zod";

import { blockNode, NO_EXTENSION_BLOCKS } from "@/components/chat/uiBlocks/catalog";
import type { BlockValue, ExtensionBlock, ExtensionBlocks } from "@/components/chat/uiBlocks/catalog";
import { extensionArgs } from "@/components/chat/uiBlocks/extensionArgs";

import { memo } from "../state/bind";
import { ExtensionBlockFrame } from "./extension-block-frame";
import type { ExtensionBlockFrameProps } from "./extension-block-frame";

export type ExtensionContextValue = {
  blocks: ExtensionBlocks;
  args: readonly Record<string, string>[];
  complete: boolean;
  answered: (name: string) => string | null;
  answer: (name: string, text: string) => Promise<void>;
  renderBlockPane?: ExtensionBlockFrameProps["renderBlockPane"];
};

export const ExtensionBlocksContext = context<() => ExtensionContextValue>(() => ({
  blocks: NO_EXTENSION_BLOCKS,
  args: [],
  complete: false,
  answered: () => null,
  answer: () => Promise.reject(new Error("This block cannot take an answer.")),
}));

export function withoutPageArgs(root: BlockValue, extensions: ExtensionBlocks) {
  const args: Record<string, string>[] = [];
  const strip = (value: BlockValue): BlockValue => {
    if (Array.isArray(value)) return value.map(strip);
    const node = blockNode.safeParse(value).data;
    if (!node) return value;
    const extension = extensions.get(node.typeName);
    if (extension) return { type: node.type, typeName: node.typeName, props: { at: args.push(extensionArgs(extension, node.props)) - 1 } };
    return { ...node, props: Object.fromEntries(Object.entries(node.props).map(([name, prop]) => [name, strip(prop)])) };
  };
  return { root: extensions.size === 0 ? root : strip(root), args };
}

export function extensionPage(value: Accessor<BlockValue>): Accessor<ExtensionBlock | undefined> {
  const extensions = ExtensionBlocksContext();
  const name = computed(() => blockNode.safeParse(value()).data?.typeName ?? "");
  return memo(() => extensions().blocks.get(name()), (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b));
}

const pageAt = z.object({ at: z.number() });

export function ExtensionPage(props: { block: ExtensionBlock; value: BlockValue }) {
  const extensions = ExtensionBlocksContext();
  const at = () => pageAt.safeParse(blockNode.safeParse(props.value).data?.props).data?.at ?? -1;
  return (
    <ExtensionBlockFrame
      block={props.block}
      args={extensions().args[at()] ?? {}}
      complete={extensions().complete}
      answered={extensions().answered(props.block.name)}
      answer={(name, text) => extensions().answer(name, text)}
      renderBlockPane={extensions().renderBlockPane}
    />
  );
}
