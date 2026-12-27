import { View } from "nsh";
import type { TextViewBlock, TextViewCustomNode, TextViewDocument } from "nsh/base";

import { inPage } from "../web/page/seam";
import { REACT_BLOCK_GAP } from "./markdown-alerts";

const SPACER = "oc-disclosure-space";
const DISCLOSURE_MARGIN = 12;
const TIGHT_CONTENT_GAP = 3.75;
const TIGHT_LIST_GAP = 4;

type Following = { gap: number; disclosure: boolean } | null;

export const mayHaveListDisclosures = (markdown: string) =>
  !inPage() && /<details/i.test(markdown) && /^[ \t>]*(?:[-*+]|\d+[.)])[ \t]/m.test(markdown);

const spacer = (height: number): TextViewBlock => ({ type: "custom", name: SPACER, attributes: { height: String(height) } });
const startsWithDisclosure = (blocks: readonly TextViewBlock[] | undefined) => blocks?.[0]?.type === "details";

function spacedList(list: Extract<TextViewBlock, { type: "list" }>, following: Following): TextViewBlock {
  const contentGap = list.loose ? REACT_BLOCK_GAP : TIGHT_CONTENT_GAP;
  const listGap = list.loose ? REACT_BLOCK_GAP : TIGHT_LIST_GAP;
  const items = list.items.map((item, index) => {
    const next = list.items[index + 1];
    const after = next ? { gap: listGap, disclosure: startsWithDisclosure(next.children) } : following;
    return { ...item, children: spacedItem(item.children, contentGap, after) };
  });
  return { ...list, items };
}

function spacedItem(blocks: readonly TextViewBlock[], gap: number, following: Following): TextViewBlock[] {
  return blocks.flatMap((block, index) => {
    const next = blocks[index + 1];
    const after = next ? { gap, disclosure: next.type === "details" } : following;
    if (block.type === "list") return [spacedList(block, after)];
    const drawn = spacedBlock(block);
    const missing = after && (block.type === "details" || after.disclosure) ? DISCLOSURE_MARGIN - gap - after.gap : 0;
    return missing > 0 ? [drawn, spacer(missing)] : [drawn];
  });
}

function spacedBlock(block: TextViewBlock): TextViewBlock {
  return block.type === "blockquote" || block.type === "details" ? { ...block, children: spacedBlocks(block.children) } : block;
}

const spacedBlocks = (blocks: readonly TextViewBlock[]): TextViewBlock[] =>
  blocks.map((block, index) => block.type === "list"
    ? spacedList(block, index + 1 < blocks.length ? { gap: REACT_BLOCK_GAP, disclosure: false } : null)
    : spacedBlock(block));

export const withDisclosureSpace = (document: TextViewDocument): TextViewDocument => ({ ...document, blocks: spacedBlocks(document.blocks) });

export function drawnDisclosureSpace(node: TextViewCustomNode) {
  return node.name === SPACER ? <View style={{ marginTop: Number(node.attributes?.height) }} /> : null;
}
